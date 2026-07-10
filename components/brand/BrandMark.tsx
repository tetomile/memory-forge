import { PRODUCT } from "@/config/product";

export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-3" aria-label={PRODUCT.name}>
      <span className="brand-glyph" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      {!compact && (
        <span className="font-semibold tracking-[-0.03em] text-[var(--ink)]">
          {PRODUCT.name}
        </span>
      )}
    </span>
  );
}
