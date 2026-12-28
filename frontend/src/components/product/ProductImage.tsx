import { useEffect, useRef, useState } from "react";

const FALLBACK = "/placeholder-product.svg";
/** Reserves its space, sits on white in both themes, and shows a neutral picture when a photo is missing or fails. */
export function ProductImage({
  src,
  alt,
  size = 320,
  className = "",
  priority = false,
}: {
  src: string | null;
  alt: string;
  size?: number;
  className?: string;
  priority?: boolean;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const ref = useRef<HTMLImageElement>(null);
  const url = !src || failed === src ? FALLBACK : src;
  // A photo can fail before React attaches its handlers to a page built ahead of time.
  useEffect(() => {
    const i = ref.current;
    if (src && i?.complete && i.naturalWidth === 0) setFailed(src);
  }, [src]);
  return (
    <img
      ref={ref}
      src={url}
      alt={alt}
      width={size}
      height={size}
      loading={priority ? "eager" : "lazy"}
      decoding="async"
      {...(priority && { fetchpriority: "high" })}
      referrerPolicy="no-referrer"
      onError={() => src && setFailed(src)}
      className={`bg-white object-contain ${className}`}
    />
  );
}
