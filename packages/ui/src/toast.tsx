import { toast as sonnerToast } from 'sonner';

/**
 * Toast Utilities
 * 
 * Helper functions for displaying toast notifications consistently.
 * Uses Sonner under the hood.
 * 
 * @example
 * ```tsx
 * import { toast } from '@rutamigo/ui';
 * 
 * // Success message
 * toast.success('Profile updated successfully!');
 * 
 * // Error message
 * toast.error('Failed to save changes');
 * 
 * // Info message
 * toast.info('Your session will expire in 5 minutes');
 * 
 * // Warning message
 * toast.warning('Please complete your profile');
 * ```
 */

export const toast = {
  /**
   * Display a success toast
   */
  success: (message: string, description?: string) => {
    sonnerToast.success(message, {
      description,
      duration: 4000,
    });
  },

  /**
   * Display an error toast
   */
  error: (message: string, description?: string) => {
    sonnerToast.error(message, {
      description,
      duration: 5000,
    });
  },

  /**
   * Display an info toast
   */
  info: (message: string, description?: string) => {
    sonnerToast.info(message, {
      description,
      duration: 4000,
    });
  },

  /**
   * Display a warning toast
   */
  warning: (message: string, description?: string) => {
    sonnerToast.warning(message, {
      description,
      duration: 4000,
    });
  },

  /**
   * Display a loading toast (useful for async operations)
   * Returns a function to dismiss the toast
   */
  loading: (message: string) => {
    const id = sonnerToast.loading(message);
    return {
      dismiss: () => sonnerToast.dismiss(id),
      success: (successMessage: string) => sonnerToast.success(successMessage, { id }),
      error: (errorMessage: string) => sonnerToast.error(errorMessage, { id }),
    };
  },

  /**
   * Dismiss a specific toast or all toasts
   */
  dismiss: (toastId?: string | number) => {
    sonnerToast.dismiss(toastId);
  },
};

// Re-export Toaster component from sonner for use in app layout
export { Toaster } from 'sonner';

// Re-export for advanced usage
export { sonnerToast };
