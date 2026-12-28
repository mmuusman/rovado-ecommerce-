import { X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { t } from "@/lib/i18n";
import { Button, IconButton } from "./Button";

// Safari does not focus a button that is tapped or clicked. It focuses the page area around it instead, so the last
// button pressed stands in for the focused element.
let pressed: HTMLElement | null = null;
if (typeof document !== "undefined")
  document.addEventListener("click", (e) => (pressed = (e.target as Element).closest<HTMLElement>("button, a")), true);

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
}
/**
 * A native modal dialog: the browser keeps focus inside and closes it on Escape. Focus returns to what opened it.
 * On phones it is a sheet attached to the bottom edge; from tablet width up it is centred.
 */
export function Dialog({ open, onClose, title, children, footer, size = "md" }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const focused = document.activeElement as HTMLElement | null;
    const opener = pressed?.isConnected && focused?.contains(pressed) ? pressed : focused;
    if (open && !d.open) d.showModal();
    if (open) document.documentElement.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = "";
      // The browser returns focus only when it closes the dialog itself, and in Safari only to the area around the button.
      if (opener?.isConnected && document.activeElement?.contains(opener)) opener.focus();
    };
  }, [open]);
  if (!open) return null;
  const width = { sm: "sm:max-w-md", md: "sm:max-w-xl", lg: "sm:max-w-3xl" }[size];
  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- Escape and the close button are the keyboard equivalents
    <dialog
      ref={ref}
      aria-labelledby={id}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className={`fixed inset-x-0 bottom-0 top-auto m-0 max-h-[88dvh] w-full max-w-none overflow-hidden rounded-t-2xl bg-surface p-0 text-ink shadow-overlay sm:inset-0 sm:m-auto sm:h-fit sm:rounded-2xl ${width}`}
    >
      <div className="flex max-h-[88dvh] flex-col">
        <div className="flex items-center justify-between gap-4 border-b border-line py-2 pl-5 pr-2">
          <h2 id={id} className="text-lg">
            {title}
          </h2>
          <IconButton label={t("Close")} onClick={onClose}>
            <X aria-hidden className="size-5" />
          </IconButton>
        </div>
        <div className="overflow-y-auto overscroll-contain p-5">{children}</div>
        {footer && (
          <div className="flex flex-wrap justify-end gap-3 border-t border-line p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
            {footer}
          </div>
        )}
      </div>
    </dialog>
  );
}
export function ConfirmDialog({
  open,
  onClose,
  title,
  body,
  confirm,
  onConfirm,
  danger = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  body: ReactNode;
  confirm: string;
  onConfirm: () => Promise<void> | void;
  danger?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
      onClose();
    }
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("Go back")}
          </Button>
          <Button variant={danger ? "danger" : "primary"} busy={busy} onClick={run}>
            {confirm}
          </Button>
        </>
      }
    >
      <div className="text-muted">{body}</div>
    </Dialog>
  );
}
