import {
	defineEcConfig,
	definePlugin,
	ExpressiveCodeAnnotation,
} from "@astrojs/starlight/expressive-code";
import { h } from "@astrojs/starlight/expressive-code/hast";

class Side extends ExpressiveCodeAnnotation {
	constructor({ side, ...options }) {
		super(options);
		this.side = side;
	}

	render({ nodesToTransform }) {
		return nodesToTransform.map((node) => h(`span.mark.${this.side}`, node));
	}
}

/** Gives every "debit" and "credit" in a code example its own side's colour. */
const sides = definePlugin({
	name: "Debit and credit sides",
	hooks: {
		annotateCode: ({ codeBlock }) => {
			for (const line of codeBlock.getLines()) {
				for (const { 0: text, 1: side, index } of line.text.matchAll(/\\?"(debit|credit)\\?"/g)) {
					const inlineRange = { columnStart: index, columnEnd: index + text.length };
					line.addAnnotation(new Side({ side, inlineRange, renderPhase: "latest" }));
				}
			}
		},
	},
});

export default defineEcConfig({
	plugins: [sides],
	themes: ["vitesse-dark", "vitesse-light"],
	minSyntaxHighlightingColorContrast: 5.5,
	defaultProps: { frame: "none" },
	styleOverrides: {
		borderRadius: "var(--exq-radius)",
		borderColor: "var(--exq-code-bg)",
		codeBackground: "var(--exq-code-bg)",
		codeFontSize: "0.8125rem",
		codeLineHeight: "1.7",
		codePaddingBlock: "1.125rem",
		codePaddingInline: "1.25rem",
		frames: { shadowColor: "transparent" },
	},
});
