import Image from "next/image";

export function LogoMark() {
  return (
    <span className="brand">
      <Image
        className="brand-mark"
        src="/pocket-caddy-icon.svg"
        alt=""
        width={24}
        height={24}
        unoptimized
      />
      <span className="brand-name">Pocket-Caddy</span>
      <span className="brand-divider" aria-hidden="true" />
      <span className="brand-word">Docs</span>
    </span>
  );
}
