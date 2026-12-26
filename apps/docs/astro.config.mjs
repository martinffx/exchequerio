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
				"@fontsource-variable/familjen-grotesk/index.css",
				"@fontsource/ibm-plex-mono/latin-400.css",
				"@fontsource/ibm-plex-mono/latin-500.css",
				"./src/styles/tokens.css",
				"./src/styles/theme.css",
			],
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
