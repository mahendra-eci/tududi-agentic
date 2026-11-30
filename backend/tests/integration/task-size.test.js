const request = require('supertest');
const app = require('../../app');
const { Task, Project } = require('../../models');
const { createTestUser } = require('../helpers/testUtils');

describe('Task Size', () => {
    let user, agent;

    beforeEach(async () => {
        user = await createTestUser({
            email: `size_${Date.now()}@example.com`,
        });
        agent = request.agent(app);
        await agent
            .post('/api/login')
            .send({ email: user.email, password: 'password123' });
    });

    // ── AC-3: Create without size → null ──
    it('POST /api/task without size returns null size', async () => {
        const res = await agent
            .post('/api/task')
            .send({ name: 'No size task' });
        expect(res.status).toBe(201);
        expect(res.body.size).toBeNull();
    });

    // ── AC-4: Create with valid sizes ──
    it.each([['S'], ['M'], ['L'], ['XL']])(
        'POST /api/task with size=%s persists and returns it',
        async (sz) => {
            const res = await agent
                .post('/api/task')
                .send({ name: 'Sized task', size: sz });
            expect(res.status).toBe(201);
            expect(res.body.size).toBe(sz);
            const dbTask = await Task.findByPk(res.body.id);
            expect(dbTask.size).toBe(sz);
        }
    );

    // ── AC-21: Invalid size values return 400, task unchanged ──
    it.each([['xl'], ['XXL'], [''], ['S '], [0], [true], [{}], [['S']]])(
        'POST /api/task with invalid size=%j returns 400',
        async (badSize) => {
            const res = await agent
                .post('/api/task')
                .send({ name: 'Bad size', size: badSize });
            expect(res.status).toBe(400);
        }
    );

    it('POST /api/task with invalid size does not create any task', async () => {
        const before = await Task.count({ where: { user_id: user.id } });
        await agent
            .post('/api/task')
            .send({ name: 'Should not exist', size: 'invalid' });
        const after = await Task.count({ where: { user_id: user.id } });
        expect(after).toBe(before);
    });

    it('POST /api/task with invalid size also changing name does not create task', async () => {
        const res = await agent
            .post('/api/task')
            .send({ name: 'Changed name', size: 'INVALID' });
        expect(res.status).toBe(400);
    });

    // ── AC-22: Update omitting size leaves it unchanged ──
    it('PATCH omitting size leaves stored size unchanged', async () => {
        const task = await Task.create({
            name: 'Task',
            user_id: user.id,
            size: 'M',
        });
        const res = await agent
            .patch(`/api/task/${task.uid}`)
            .send({ name: 'Updated name' });
        expect(res.status).toBe(200);
        expect(res.body.size).toBe('M');
    });

    // ── AC-5: Clear size with null ──
    it('PATCH with size=null clears size', async () => {
        const task = await Task.create({
            name: 'Task',
            user_id: user.id,
            size: 'L',
        });
        const res = await agent
            .patch(`/api/task/${task.uid}`)
            .send({ size: null });
        expect(res.status).toBe(200);
        expect(res.body.size).toBeNull();
    });

    // ── AC-12: Changing size leaves other fields unchanged ──
    it('PATCH size does not change priority or other fields', async () => {
        const task = await Task.create({
            name: 'Task',
            user_id: user.id,
            priority: 2,
            size: null,
        });
        const res = await agent
            .patch(`/api/task/${task.uid}`)
            .send({ size: 'S' });
        expect(res.status).toBe(200);
        expect(res.body.priority).toBe(2);
        expect(res.body.name).toBe('Task');
    });

    // ── AC-13: Any priority can coexist with any size ──
    it.each([
        [0, 'S'],
        [1, 'M'],
        [2, 'XL'],
        [0, null],
    ])('priority=%d and size=%s coexist', async (prio, sz) => {
        const res = await agent
            .post('/api/task')
            .send({ name: 'P+S task', priority: prio, size: sz });
        expect(res.status).toBe(201);
        expect(res.body.priority).toBe(prio);
        expect(res.body.size).toBe(sz);
    });

    // ── AC-21 for PATCH ──
    it('PATCH with invalid size returns 400 and task name is unchanged', async () => {
        const task = await Task.create({
            name: 'Original',
            user_id: user.id,
            size: 'M',
        });
        const res = await agent
            .patch(`/api/task/${task.uid}`)
            .send({ name: 'Changed', size: 'xl' });
        expect(res.status).toBe(400);
        const dbTask = await Task.findByPk(task.id);
        expect(dbTask.name).toBe('Original');
        expect(dbTask.size).toBe('M');
    });

    // ── AC-19: 403/400 leaves task unchanged ──
    it('PATCH with invalid size does not modify the task', async () => {
        const task = await Task.create({
            name: 'Intact',
            user_id: user.id,
            size: 'L',
        });
        await agent.patch(`/api/task/${task.uid}`).send({ size: 'BAD' });
        const dbTask = await Task.findByPk(task.id);
        expect(dbTask.size).toBe('L');
    });

    // ── AC-15: size in GET response ──
    it('GET /api/task/:uid includes size', async () => {
        const task = await Task.create({
            name: 'Task',
            user_id: user.id,
            size: 'XL',
        });
        const res = await agent.get(`/api/task/${task.uid}`);
        expect(res.status).toBe(200);
        expect(res.body.size).toBe('XL');
    });

    // ── AC-15: size in list response ──
    it('GET /api/tasks includes size for each task', async () => {
        await Task.create({ name: 'Task A', user_id: user.id, size: 'S' });
        const res = await agent.get('/api/tasks');
        expect(res.status).toBe(200);
        const withSize = res.body.tasks.find((t) => t.size === 'S');
        expect(withSize).toBeDefined();
    });

    // ── AC-15: can_edit in GET ──
    it('GET /api/task/:uid includes can_edit=true for owner', async () => {
        const task = await Task.create({ name: 'Task', user_id: user.id });
        const res = await agent.get(`/api/task/${task.uid}`);
        expect(res.status).toBe(200);
        expect(res.body.can_edit).toBe(true);
    });

    // ── AC-15: can_edit in POST response ──
    it('POST /api/task includes can_edit=true for creator', async () => {
        const res = await agent.post('/api/task').send({ name: 'New task' });
        expect(res.status).toBe(201);
        expect(res.body.can_edit).toBe(true);
    });

    // ── AC-20: Owner can change size ──
    it('Owner can update size', async () => {
        const task = await Task.create({ name: 'Task', user_id: user.id });
        const res = await agent
            .patch(`/api/task/${task.uid}`)
            .send({ size: 'M' });
        expect(res.status).toBe(200);
        expect(res.body.size).toBe('M');
    });

    // ── AC-18: ro/none user gets 403, nothing changes ──
    it('ro project member cannot update task size (gets 403)', async () => {
        const owner = await createTestUser({
            email: `owner_ro_${Date.now()}@example.com`,
        });
        const ownerAgent = request.agent(app);
        await ownerAgent
            .post('/api/login')
            .send({ email: owner.email, password: 'password123' });
        const projectRes = await ownerAgent
            .post('/api/project')
            .send({ name: 'RO Project' });
        const project = projectRes.body;
        const task = await Task.create({
            name: 'Task',
            user_id: owner.id,
            project_id: project.id,
            size: 'S',
        });
        await ownerAgent.post('/api/shares').send({
            resource_type: 'project',
            resource_uid: project.uid,
            target_user_email: user.email,
            access_level: 'ro',
        });
        const res = await agent
            .patch(`/api/task/${task.uid}`)
            .send({ size: 'M' });
        expect(res.status).toBe(403);
        const dbTask = await Task.findByPk(task.id);
        expect(dbTask.size).toBe('S');
    });

    // ── AC-20: rw project member can update task size ──
    it('rw project member can update task size', async () => {
        const owner = await createTestUser({
            email: `owner_rw_${Date.now()}@example.com`,
        });
        const ownerAgent = request.agent(app);
        await ownerAgent
            .post('/api/login')
            .send({ email: owner.email, password: 'password123' });
        const projectRes = await ownerAgent
            .post('/api/project')
            .send({ name: 'RW Project' });
        const project = projectRes.body;
        const task = await Task.create({
            name: 'Task',
            user_id: owner.id,
            project_id: project.id,
        });
        await ownerAgent.post('/api/shares').send({
            resource_type: 'project',
            resource_uid: project.uid,
            target_user_email: user.email,
            access_level: 'rw',
        });
        const res = await agent
            .patch(`/api/task/${task.uid}`)
            .send({ size: 'L' });
        expect(res.status).toBe(200);
        expect(res.body.size).toBe('L');
    });

    // ── AC-28: New subtasks have null size ──
    it('subtasks created with parent have null size', async () => {
        const res = await agent.post('/api/task').send({
            name: 'Parent',
            subtasks: [{ name: 'Sub', isNew: true }],
        });
        expect(res.status).toBe(201);
        expect(res.body.subtasks[0].size).toBeNull();
    });

    // ── AC-9: subtasks[].size ignored in parent PATCH ──
    it('subtasks[].size in parent PATCH payload is ignored', async () => {
        const parent = await Task.create({ name: 'Parent', user_id: user.id });
        const sub = await Task.create({
            name: 'Sub',
            user_id: user.id,
            parent_task_id: parent.id,
            size: 'M',
        });
        await agent.patch(`/api/task/${parent.uid}`).send({
            subtasks: [{ id: sub.id, name: 'Sub', size: 'XL' }],
        });
        const dbSub = await Task.findByPk(sub.id);
        // size on subtask should still be M (ignored from parent payload)
        expect(dbSub.size).toBe('M');
    });

    // ── AC-25: rw project member can change subtask size created by another user ──
    it('rw project member can PATCH subtask owned by another user', async () => {
        const owner = await createTestUser({
            email: `owner_${Date.now()}@example.com`,
        });
        const ownerAgent = request.agent(app);
        await ownerAgent
            .post('/api/login')
            .send({ email: owner.email, password: 'password123' });
        const projectRes = await ownerAgent
            .post('/api/project')
            .send({ name: 'Shared Sub Project' });
        const project = projectRes.body;
        const parentTask = await Task.create({
            name: 'Parent',
            user_id: owner.id,
            project_id: project.id,
        });
        const subtask = await Task.create({
            name: 'Sub',
            user_id: owner.id,
            parent_task_id: parentTask.id,
        });
        await ownerAgent.post('/api/shares').send({
            resource_type: 'project',
            resource_uid: project.uid,
            target_user_email: user.email,
            access_level: 'rw',
        });
        // collaborator can patch the subtask via its own uid; subtask inherits parent → project rw
        const res = await agent
            .patch(`/api/task/${subtask.uid}`)
            .send({ size: 'S' });
        expect(res.status).toBe(200);
        expect(res.body.size).toBe('S');
    });

    // ── AC-26: user without parent access has no subtask access ──
    it('user without parent access gets 403 on subtask', async () => {
        const owner = await createTestUser({
            email: `owner2_${Date.now()}@example.com`,
        });
        const parentTask = await Task.create({
            name: 'Parent',
            user_id: owner.id,
        });
        const subtask = await Task.create({
            name: 'Sub',
            user_id: owner.id,
            parent_task_id: parentTask.id,
        });
        const res = await agent
            .patch(`/api/task/${subtask.uid}`)
            .send({ size: 'M' });
        expect(res.status).toBe(403);
    });

    // ── AC-31: Can change size on done/archived/cancelled ──
    it.each([
        [Task.STATUS.DONE],
        [Task.STATUS.ARCHIVED],
        [Task.STATUS.CANCELLED],
    ])('can update size on task with status=%d', async (status) => {
        const task = await Task.create({
            name: 'Task',
            user_id: user.id,
            status,
        });
        const res = await agent
            .patch(`/api/task/${task.uid}`)
            .send({ size: 'XL' });
        expect(res.status).toBe(200);
        expect(res.body.size).toBe('XL');
    });

    // ── Validation order: recurring parent not written on bad size ──
    it('PATCH with invalid size does not write recurring parent', async () => {
        const parent = await Task.create({
            name: 'Weekly',
            user_id: user.id,
            recurrence_type: 'weekly',
            recurrence_interval: 1,
        });
        const child = await Task.create({
            name: 'Child',
            user_id: user.id,
            recurring_parent_id: parent.id,
        });
        const res = await agent.patch(`/api/task/${child.uid}`).send({
            size: 'invalid',
            update_parent_recurrence: true,
            recurrence_interval: 999,
        });
        expect(res.status).toBe(400);
        const dbParent = await Task.findByPk(parent.id);
        // Parent's recurrence_interval should NOT have changed
        expect(dbParent.recurrence_interval).toBe(1);
    });
});
