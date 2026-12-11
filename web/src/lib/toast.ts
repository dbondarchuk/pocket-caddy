import { toast } from "sonner";

export function toastSuccess(message: string) {
  toast.success(message);
}

export function toastError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (!message.trim()) return;

  toast.error(message, { duration: 8000 });
}
