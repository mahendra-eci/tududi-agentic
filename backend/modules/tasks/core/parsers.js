const { Task } = require('../../../models');

function parsePriority(priority) {
    if (priority === undefined) return null;
    return typeof priority === 'string'
        ? Task.getPriorityValue(priority)
        : priority;
}

function parseStatus(status, defaultStatus = Task.STATUS.NOT_STARTED) {
    if (status === undefined) return defaultStatus;
    return typeof status === 'string' ? Task.getStatusValue(status) : status;
}

const VALID_SIZES = new Set(['S', 'M', 'L', 'XL']);

/**
 * Strictly validates a size value.
 * Returns the size string unchanged when valid, null when explicitly null/undefined,
 * and throws an Error for any other input.
 */
function parseSize(size) {
    if (size === undefined || size === null) return null;
    if (typeof size !== 'string') {
        throw new Error(
            `Invalid size value. Allowed values are: S, M, L, XL or null.`
        );
    }
    if (!VALID_SIZES.has(size)) {
        throw new Error(
            `Invalid size "${size}". Allowed values are: S, M, L, XL or null.`
        );
    }
    return size;
}

module.exports = {
    parsePriority,
    parseStatus,
    parseSize,
};
