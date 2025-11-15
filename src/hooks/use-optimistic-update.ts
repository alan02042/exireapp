import { useCallback } from 'react';
import { useToast } from './use-toast';

interface OptimisticUpdateOptions {
  loadingMessage?: string;
  successMessage?: string;
  errorMessage?: string;
}

/**
 * A custom hook for performing optimistic updates with automatic rollback on error.
 * It provides a function to execute an optimistic update flow.
 */
export function useOptimisticUpdate() {
  const { toast } = useToast();

  /**
   * Executes an optimistic update.
   *
   * @template T The expected return type of the server action.
   * @param {() => void} applyOptimistic A function to apply the immediate optimistic local state change.
   * @param {() => Promise<T>} serverAction An asynchronous function that performs the actual server call.
   * @param {() => void} rollbackOptimistic A function to revert the local state change if the server action fails.
   * @param {OptimisticUpdateOptions} [options] Optional configuration for toast messages.
   * @returns {Promise<{ success: boolean; data?: T; error?: any }>} A promise that resolves with the success status and data/error.
   */
  const optimisticUpdate = useCallback(
    async <T>(
      applyOptimistic: () => void,
      serverAction: () => Promise<T>,
      rollbackOptimistic: () => void,
      options?: OptimisticUpdateOptions
    ): Promise<{ success: boolean; data?: T; error?: any }> => {
      let toastId: string | undefined;

      if (options?.loadingMessage) {
        toastId = toast({
          title: options.loadingMessage,
          duration: Infinity, // Keep indefinitely until dismissed or updated
        }).id;
      }

      // 1. Apply the optimistic local state update
      applyOptimistic();

      try {
        // 2. Perform the server action
        const result = await serverAction();

        // If successful, update the toast and return success
        if (toastId) {
          toast({
            ...(toastId ? { id: toastId as any } : {}),
            title: options?.successMessage || 'Success!',
            variant: 'default',
            duration: 3000,
          });
        } else if (options?.successMessage) {
          toast({
            title: options.successMessage,
            variant: 'default',
            duration: 3000,
          });
        }

        return { success: true, data: result };
      } catch (error: any) {
        // 3. If action fails, rollback the local state
        rollbackOptimistic();

        // Update the toast to show error
        if (toastId) {
          toast({
            ...(toastId ? { id: toastId as any } : {}),
            title: options?.errorMessage || 'Failed!',
            description: error.message || 'An unexpected error occurred.',
            variant: 'destructive',
            duration: 5000,
          });
        } else if (options?.errorMessage) {
          toast({
            title: options.errorMessage,
            description: error.message || 'An unexpected error occurred.',
            variant: 'destructive',
            duration: 5000,
          });
        }

        console.error('Optimistic update failed:', error);
        return { success: false, error };
      }
    },
    [toast]
  );

  return { optimisticUpdate };
}
