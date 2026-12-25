import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";
import starlightLinksValidator from "starlight-links-validator";

export default defineConfig({
	site: "https://docs.exchequer.io",
	devToolbar: { enabled: false },
	integrations: [
		starlight({
			title: "Exchequer",
			logo: { light: "./src/assets/mark-light.svg", dark: "./src/assets/mark-dark.svg", alt: "" },
			components: { Hero: "./src/components/Hero.astro" },
			favicon: "/favicon.svg",
			customCss: [
				"@fontsource-variable/ibm-plex-sans/index.css",
				"@fontsource/ibm-plex-mono/latin-400.css",
				"@fontsource/ibm-plex-mono/latin-500.css",
				"./src/styles/tokens.css",
				"./src/styles/theme.css",
			],
			expressiveCode: {
				// One dark theme for both modes: code is the one dark surface on the page.
				themes: ["vitesse-dark"],
				minSyntaxHighlightingColorContrast: 6.5,
				defaultProps: { frame: "none" },
				styleOverrides: {
					borderRadius: "var(--exq-radius)",
					borderColor: "var(--exq-code-rule)",
					codeBackground: "var(--exq-code-bg)",
					codeFontSize: "0.8125rem",
					codeLineHeight: "1.7",
					codePaddingBlock: "1.125rem",
					codePaddingInline: "1.5rem",
					frames: { shadowColor: "transparent" },
				},
			},
			social: [
				{
					icon: "github",
					label: "GitHub",
					href: "https://github.com/martinffx/exchequerio",
				},
			],
			plugins: [
				starlightLinksValidator({
					// /reference is served by the API reference page, not by Starlight content.
					// Scalar anchors are client-side and may contain slashes, hence the "/**" form.
					exclude: ["/reference", "/reference#*", "/reference#*/**", "/openapi.json"],
				}),
			],
			sidebar: [
				{
					label: "Get started",
					items: [{ slug: "introduction" }, { slug: "quickstart" }],
				},
				{
					label: "Concepts",
					items: [
						{ slug: "concepts/ledgers-and-assets" },
						{ slug: "concepts/accounts" },
						{ slug: "concepts/transactions" },
						{ slug: "concepts/balances" },
						{ slug: "concepts/categories" },
						{ slug: "concepts/settlements" },
						{ slug: "concepts/balance-monitors" },
					],
				},
				{
					label: "Guides",
					items: [
						{ slug: "guides/category-balances" },
						{ slug: "guides/post-transactions" },
						{ slug: "guides/settle-accounts" },
						{ slug: "guides/monitor-balances" },
					],
				},
				{
					label: "API",
					items: [
						{ slug: "api/authentication" },
						{ slug: "api/conventions" },
						{ slug: "api/errors" },
						{ label: "API reference", link: "/reference" },
					],
				},
				{
					label: "Cookbook",
					items: [
						{ slug: "cookbook/digital-wallet" },
						{ slug: "cookbook/brokerage-omnibus" },
						{ slug: "cookbook/marketplace-payouts" },
						{ slug: "cookbook/usage-credits" },
					],
				},
			],
		}),
	],
});
