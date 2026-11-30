import { useState, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Task, TaskSize } from '../entities/Task';
import { updateTask } from '../utils/tasksService';
import { useStore } from '../store/useStore';

interface UseSizeUpdateOptions {
    /** Replace the task in page-local state after a successful save */
    onTaskUpdate?: (task: Task) => void;
}

interface UseSizeUpdateReturn {
    /** The optimistically-displayed size (pending or confirmed) */
    pendingSize: TaskSize | null | undefined;
    /** True while the PATCH request is in flight */
    saving: boolean;
    /** Call this when the user picks a new size */
    handleSizeChange: (newSize: TaskSize | null) => Promise<void>;
}

/**
 * Shared optimistic save/rollback handler for task size.
 *
 * Shows the new value immediately, PATCHes the server with { size },
 * replaces the task in page state and in tasksStore on success,
 * or reverts + shows an error toast on failure.
 */
export function useSizeUpdate(
    task: Task,
    options: UseSizeUpdateOptions = {}
): UseSizeUpdateReturn {
    const { t } = useTranslation();
    const updateTaskInStore = useStore((s: any) => s.tasksStore.updateTaskInStore);

    const confirmedSize = task.size ?? null;
    const [pendingSize, setPendingSize] = useState<TaskSize | null | undefined>(undefined);
    const [saving, setSaving] = useState(false);

    const handleSizeChange = useCallback(
        async (newSize: TaskSize | null) => {
            if (!task.uid) return;

            // Optimistic update
            setPendingSize(newSize);
            setSaving(true);

            try {
                const updated = await updateTask(task.uid, { size: newSize });
                // Persist confirmed value
                setPendingSize(undefined);
                updateTaskInStore({ ...task, ...updated });
                options.onTaskUpdate?.({ ...task, ...updated });
            } catch (err: any) {
                // Rollback
                setPendingSize(undefined);
                const is403 = err?.status === 403;
                const message = is403
                    ? t('size.permissionError', "You don't have permission to edit this task.")
                    : t('size.saveError', 'Failed to save size.');
                // Simple toast: use browser alert as lightweight fallback when no toast system available
                // Replace with your project's toast/notification utility if present
                console.error('[useSizeUpdate]', message, err);
                // Try to surface to user via a dispatched event that toasts can listen to
                window.dispatchEvent(
                    new CustomEvent('app:toast', {
                        detail: { message, type: 'error' },
                    })
                );
            } finally {
                setSaving(false);
            }
        },
        [task, t, updateTaskInStore, options]
    );

    const displayedSize: TaskSize | null | undefined =
        pendingSize !== undefined ? pendingSize : confirmedSize;

    return { pendingSize: displayedSize, saving, handleSizeChange };
}
