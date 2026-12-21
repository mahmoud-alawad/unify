import { defineConfig } from "vitepress";

export default defineConfig({
  title: "Unify",
  description: "One formatter interface for every language and project.",
  base: "/unify/",
  cleanUrls: true,
  themeConfig: {
    logo: "/unify-logo.svg",
    nav: [
      { text: "Guide", link: "/getting-started" },
      { text: "CLI", link: "/cli" },
      { text: "Configuration", link: "/configuration" },
      { text: "VS Code", link: "/vscode-extension" },
      { text: "GitHub", link: "https://github.com/mahmoud-alawad/unify" }
    ],
    sidebar: [
      {
        text: "Introduction",
        items: [
          { text: "Overview", link: "/" },
          { text: "Getting started", link: "/getting-started" }
        ]
      },
      {
        text: "Using Unify",
        items: [
          { text: "CLI reference", link: "/cli" },
          { text: "Configuration", link: "/configuration" },
          { text: "VS Code extension", link: "/vscode-extension" }
        ]
      },
      {
        text: "Help",
        items: [{ text: "Troubleshooting", link: "/troubleshooting" }]
      }
    ],
    socialLinks: [
      { icon: "github", link: "https://github.com/mahmoud-alawad/unify" }
    ],
    footer: {
      message: "Released under the MIT License.",
      copyright: "Copyright © Unify contributors"
    },
    editLink: {
      pattern: "https://github.com/mahmoud-alawad/unify/edit/main/docs/:path",
      text: "Edit this page on GitHub"
    }
  }
});
