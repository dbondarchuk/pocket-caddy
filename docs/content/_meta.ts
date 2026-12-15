import type { MetaRecord } from "nextra";

const sectionTheme = {
  timestamp: false,
  typesetting: "article" as const,
};

const meta: MetaRecord = {
  index: "Introduction",
  "getting-started": {
    title: "Getting started",
    theme: sectionTheme,
  },
  sites: {
    title: "Sites",
    theme: sectionTheme,
  },
  certs: {
    title: "Certificates",
    theme: sectionTheme,
  },
  dns: {
    title: "DNS",
    theme: sectionTheme,
  },
  config: {
    title: "Config",
    theme: sectionTheme,
  },
  settings: {
    title: "Settings",
    theme: sectionTheme,
  },
  troubleshooting: {
    title: "Troubleshooting",
    theme: sectionTheme,
  },
};

export default meta;
