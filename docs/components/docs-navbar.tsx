import { LogoMark } from "@/components/logo";
import { Navbar } from "nextra-theme-docs";

export const docsNavbar = (
  <Navbar logo={<LogoMark />}>
    <a
      className="nav-text-link"
      href="https://github.com/dbondarchuk/pocket-caddy"
    >
      GitHub
    </a>
  </Navbar>
);

export const docsNextThemes = {
  attribute: "class" as const,
  defaultTheme: "dark",
  disableTransitionOnChange: true,
  storageKey: "pocket-caddy-docs-theme",
};
