import { CircleAlert, Eye, EyeOff } from "lucide-react";
import {
  useId,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { t } from "@/lib/i18n";

const CONTROL =
  "block w-full min-w-0 min-h-11 rounded-control border border-control bg-surface px-3 text-base text-ink placeholder:text-muted aria-[invalid=true]:border-danger aria-[invalid=true]:ring-1 aria-[invalid=true]:ring-danger disabled:opacity-60";
interface Shared {
  label: string;
  error?: string | null;
  hint?: ReactNode;
  className?: string;
  optional?: boolean;
}
interface WrapProps extends Shared {
  children: (a: {
    id: string;
    "aria-invalid": boolean | undefined;
    "aria-describedby": string | undefined;
    className: string;
  }) => ReactNode;
}

function Wrap({ label, error, hint, className = "", optional, children }: WrapProps) {
  const id = useId();
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  return (
    <div className={`min-w-0 ${className}`}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold">
        {label}
        {optional && <span className="font-normal text-muted"> {t("(optional)")}</span>}
      </label>
      {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": described, className: CONTROL })}
      {hint && (
        <p id={`${id}-hint`} className="mt-1.5 text-sm text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="mt-1.5 flex items-start gap-1.5 text-sm font-medium text-danger">
          <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}
export function Field({
  label,
  error,
  hint,
  className,
  optional,
  ...input
}: Shared & Omit<InputHTMLAttributes<HTMLInputElement>, "className">) {
  return <Wrap {...{ label, error, hint, className, optional }}>{(a) => <input {...a} {...input} />}</Wrap>;
}
export function SelectField({
  label,
  error,
  hint,
  className,
  optional,
  children,
  ...select
}: Shared & Omit<SelectHTMLAttributes<HTMLSelectElement>, "className">) {
  return (
    <Wrap {...{ label, error, hint, className, optional }}>
      {(a) => (
        <select {...a} {...select}>
          {children}
        </select>
      )}
    </Wrap>
  );
}
export function TextareaField({
  label,
  error,
  hint,
  className,
  optional,
  ...area
}: Shared & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "className">) {
  return (
    <Wrap {...{ label, error, hint, className, optional }}>
      {(a) => <textarea rows={4} {...area} {...a} className={`${a.className} py-2.5`} />}
    </Wrap>
  );
}
export function PasswordField(props: Shared & Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "type">) {
  const [shown, setShown] = useState(false);
  const { label, error, hint, className, optional, ...input } = props;
  const Icon = shown ? EyeOff : Eye;
  return (
    <Wrap {...{ label, error, hint, className, optional }}>
      {(a) => (
        <div className="relative">
          <input {...input} {...a} type={shown ? "text" : "password"} className={`${a.className} pr-12`} />
          <button
            type="button"
            aria-label={shown ? t("Hide password") : t("Show password")}
            aria-pressed={shown}
            onClick={() => setShown(!shown)}
            className="absolute inset-y-0 right-0 grid w-11 place-items-center text-muted hover:text-ink"
          >
            <Icon aria-hidden className="size-5" />
          </button>
        </div>
      )}
    </Wrap>
  );
}
export function Checkbox({
  label,
  hint,
  className = "",
  ...input
}: { label: ReactNode; hint?: ReactNode } & Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  const id = useId();
  return (
    <div className={`flex gap-3 ${className}`}>
      <input
        id={id}
        type="checkbox"
        className="mt-3 size-5 shrink-0 accent-[rgb(var(--brand))]"
        aria-describedby={hint ? `${id}-hint` : undefined}
        {...input}
      />
      <label htmlFor={id} className="flex min-h-11 flex-col justify-center py-1.5 text-sm">
        <span>{label}</span>
        {hint && (
          <span id={`${id}-hint`} className="text-muted">
            {hint}
          </span>
        )}
      </label>
    </div>
  );
}
/** Moves focus to the first field with a problem once errors have rendered. */
export const focusFirstError = (form: HTMLElement | null) =>
  requestAnimationFrame(() => form?.querySelector<HTMLElement>('[aria-invalid="true"], [role="alert"]')?.focus());
