const supportEmail = process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim();

export const PRODUCT = {
  name: process.env.NEXT_PUBLIC_PRODUCT_NAME?.trim() || "Memory Forge",
  shortName: "MF",
  tagline: "読むためのPDFを、思い出せる知識へ。",
  description:
    "PDFの知識を、根拠付きの想起課題と間隔反復へ変換する学習基盤。",
  supportEmail:
    supportEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supportEmail)
      ? supportEmail
      : null,
} as const;
