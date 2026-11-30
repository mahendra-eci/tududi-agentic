const { Op } = require('sequelize');
const { Project, Task, Note, Permission } = require('../models');
const { isAdmin } = require('./rolesService');

const ACCESS = { NONE: 'none', RO: 'ro', RW: 'rw', ADMIN: 'admin' };

async function getSharedUidsForUser(resourceType, userId) {
    const rows = await Permission.findAll({
        where: { user_id: userId, resource_type: resourceType },
        attributes: ['resource_uid'],
        raw: true,
    });
    const set = new Set(rows.map((r) => r.resource_uid));
    return Array.from(set);
}

async function getAccess(userId, resourceType, resourceUid) {
    if (await isAdmin(userId)) return ACCESS.ADMIN;

    // ownership via model
    if (resourceType === 'project') {
        const proj = await Project.findOne({
            where: { uid: resourceUid },
            attributes: ['user_id'],
            raw: true,
        });
        if (!proj) return ACCESS.NONE;
        if (proj.user_id === userId) return ACCESS.RW;
    } else if (resourceType === 'task') {
        const t = await Task.findOne({
            where: { uid: resourceUid },
            attributes: ['user_id', 'project_id', 'parent_task_id'],
            raw: true,
        });
        if (!t) return ACCESS.NONE;
        if (t.user_id === userId) return ACCESS.RW;

        // Check if user has access through the parent project
        if (t.project_id) {
            const project = await Project.findOne({
                where: { id: t.project_id },
                attributes: ['uid'],
                raw: true,
            });
            if (project) {
                const projectAccess = await getAccess(
                    userId,
                    'project',
                    project.uid
                );
                if (projectAccess !== ACCESS.NONE) {
                    return projectAccess; // Inherit access from project
                }
            }
        }

        // Subtask: inherit access from parent task (guard against cycles, limit depth)
        if (t.parent_task_id) {
            const parentTask = await Task.findOne({
                where: { id: t.parent_task_id },
                attributes: ['uid'],
                raw: true,
            });
            if (parentTask) {
                const parentAccess = await getAccess(
                    userId,
                    'task',
                    parentTask.uid
                );
                if (parentAccess !== ACCESS.NONE) {
                    return parentAccess;
                }
            }
        }
    } else if (resourceType === 'note') {
        const n = await Note.findOne({
            where: { uid: resourceUid },
            attributes: ['user_id', 'project_id'],
            raw: true,
        });
        if (!n) return ACCESS.NONE;
        if (n.user_id === userId) return ACCESS.RW;

        // Check if user has access through the parent project
        if (n.project_id) {
            const project = await Project.findOne({
                where: { id: n.project_id },
                attributes: ['uid'],
                raw: true,
            });
            if (project) {
                const projectAccess = await getAccess(
                    userId,
                    'project',
                    project.uid
                );
                if (projectAccess !== ACCESS.NONE) {
                    return projectAccess; // Inherit access from project
                }
            }
        }
    }

    // shared
    const perm = await Permission.findOne({
        where: {
            user_id: userId,
            resource_type: resourceType,
            resource_uid: resourceUid,
        },
        attributes: ['access_level'],
        raw: true,
    });
    return perm ? perm.access_level : ACCESS.NONE;
}

async function ownershipOrPermissionWhere(resourceType, userId, cache = null) {
    // Check cache first (request-scoped)
    const cacheKey = `permission_${resourceType}_${userId}`;
    if (cache && cache.has(cacheKey)) {
        return cache.get(cacheKey);
    }

    // Build WHERE clause for resource queries based on ownership and sharing permissions
    // Note: isAdmin expects a UID, but we might receive a numeric ID
    // Get the user's UID if we received a numeric ID
    let userUid = userId;
    if (typeof userId === 'number' || !isNaN(parseInt(userId))) {
        const { User } = require('../models');
        const user = await User.findByPk(userId, {
            attributes: ['uid', 'email'],
        });
        if (user) {
            userUid = user.uid;
        }
    }

    const isUserAdmin = await isAdmin(userUid);

    // Admin users should NOT see all resources automatically
    // They should only see their own resources and shared resources, like regular users
    // If admin-level system-wide visibility is needed, it should be via dedicated admin endpoints

    const sharedUids = await getSharedUidsForUser(resourceType, userId);

    // For tasks and notes, also include items from shared projects
    if (resourceType === 'task' || resourceType === 'note') {
        const sharedProjectUids = await getSharedUidsForUser('project', userId);

        // Get the project IDs for shared projects
        let sharedProjectIds = [];
        if (sharedProjectUids.length > 0) {
            const projects = await Project.findAll({
                where: { uid: { [Op.in]: sharedProjectUids } },
                attributes: ['id'],
                raw: true,
            });
            sharedProjectIds = projects.map((p) => p.id);
        }

        const conditions = [
            { user_id: userId }, // Items owned by user
        ];

        if (sharedUids.length > 0) {
            conditions.push({ uid: { [Op.in]: sharedUids } }); // Items directly shared with user
        }

        if (sharedProjectIds.length > 0) {
            conditions.push({ project_id: { [Op.in]: sharedProjectIds } }); // Items in shared projects
        }

        const result = { [Op.or]: conditions };
        if (cache) cache.set(cacheKey, result);
        return result;
    }

    // For other resource types (projects, etc.), use the original logic
    const result = {
        [Op.or]: [
            { user_id: userId },
            sharedUids.length
                ? { uid: { [Op.in]: sharedUids } }
                : { uid: null },
        ],
    };
    if (cache) cache.set(cacheKey, result);
    return result;
}

/**
 * Batch helper: given a userId and an array of tasks (plain objects or model instances),
 * returns a Map<taskUid, boolean> indicating whether the user can edit each task.
 *
 * Rules (mirrors getAccess logic):
 *   - system admin → true
 *   - task owner → true
 *   - project share rw/admin → true
 *   - direct task share rw/admin → true
 *   - subtask: inherits parent's can_edit
 *
 * Keeps query count bounded: one admin check, one project-permissions query,
 * one task-permissions query, then resolves subtask inheritance in memory.
 */
async function batchCanEdit(userId, tasks) {
    const result = new Map();
    if (!tasks || tasks.length === 0) return result;

    const isUserAdmin = await isAdmin(userId);

    if (isUserAdmin) {
        for (const t of tasks) {
            result.set(t.uid, true);
        }
        return result;
    }

    // Gather all project IDs and task UIDs
    const projectIdSet = new Set();
    for (const t of tasks) {
        if (t.project_id) projectIdSet.add(t.project_id);
    }

    // Fetch project UIDs for project-based access check
    let projectUidById = new Map();
    if (projectIdSet.size > 0) {
        const projects = await Project.findAll({
            where: { id: Array.from(projectIdSet) },
            attributes: ['id', 'uid'],
            raw: true,
        });
        for (const p of projects) projectUidById.set(p.id, p.uid);
    }

    // Fetch project-level permissions for the user
    const sharedProjectUids = await getSharedUidsForUser('project', userId);
    const sharedProjectUidSet = new Set(sharedProjectUids);

    // Fetch project access levels for projects the user has access to
    const projectAccessMap = new Map();
    if (sharedProjectUids.length > 0) {
        const perms = await Permission.findAll({
            where: {
                user_id: userId,
                resource_type: 'project',
                resource_uid: { [Op.in]: sharedProjectUids },
            },
            attributes: ['resource_uid', 'access_level'],
            raw: true,
        });
        for (const p of perms) {
            projectAccessMap.set(p.resource_uid, p.access_level);
        }
        // Also check project ownership
        if (projectIdSet.size > 0) {
            const ownedProjects = await Project.findAll({
                where: { id: Array.from(projectIdSet), user_id: userId },
                attributes: ['uid'],
                raw: true,
            });
            for (const p of ownedProjects) {
                projectAccessMap.set(p.uid, ACCESS.RW);
            }
        }
    } else if (projectIdSet.size > 0) {
        const ownedProjects = await Project.findAll({
            where: { id: Array.from(projectIdSet), user_id: userId },
            attributes: ['uid'],
            raw: true,
        });
        for (const p of ownedProjects) {
            projectAccessMap.set(p.uid, ACCESS.RW);
        }
    }

    // Fetch direct task permissions for the user
    const taskUids = tasks.map((t) => t.uid);
    const taskPermissions = await Permission.findAll({
        where: {
            user_id: userId,
            resource_type: 'task',
            resource_uid: { [Op.in]: taskUids },
        },
        attributes: ['resource_uid', 'access_level'],
        raw: true,
    });
    const taskPermMap = new Map();
    for (const p of taskPermissions) {
        taskPermMap.set(p.resource_uid, p.access_level);
    }

    // Build a uid→task map for subtask parent resolution
    const taskByUid = new Map();
    for (const t of tasks) taskByUid.set(t.uid, t);

    // Determine can_edit for each task
    function resolveCanEdit(task, depth = 0) {
        if (depth > 5) return false; // cycle guard

        // Owner
        if (task.user_id === userId) return true;

        // Project-level access
        if (task.project_id) {
            const projectUid = projectUidById.get(task.project_id);
            if (projectUid) {
                const level = projectAccessMap.get(projectUid);
                if (level === ACCESS.RW || level === ACCESS.ADMIN) return true;
            }
        }

        // Direct task permission
        const directLevel = taskPermMap.get(task.uid);
        if (directLevel === ACCESS.RW || directLevel === ACCESS.ADMIN)
            return true;

        // Subtask: inherit from parent (if parent is in the same batch)
        if (task.parent_task_id) {
            // Look up parent by id among the batch
            for (const [, t] of taskByUid) {
                if (t.id === task.parent_task_id) {
                    return resolveCanEdit(t, depth + 1);
                }
            }
        }

        return false;
    }

    for (const t of tasks) {
        result.set(t.uid, resolveCanEdit(t));
    }

    return result;
}

module.exports = {
    ACCESS,
    getAccess,
    ownershipOrPermissionWhere,
    getSharedUidsForUser,
    batchCanEdit,
};
