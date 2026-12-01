import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sslOptionsFromUrl } from "./database";

let directory: string;
let files: { ca: string; cert: string; key: string };

beforeAll(() => {
	directory = mkdtempSync(join(tmpdir(), "ssl-options-"));
	files = {
		ca: join(directory, "ca.pem"),
		cert: join(directory, "client.pem"),
		key: join(directory, "client.key"),
	};
	writeFileSync(files.ca, "ca-contents");
	writeFileSync(files.cert, "cert-contents");
	writeFileSync(files.key, "key-contents");
});

afterAll(() => rmSync(directory, { recursive: true, force: true }));

const urlWith = (query: Record<string, string>) =>
	`postgresql://user:pass@db.example:5432/ledger?${new URLSearchParams(query).toString()}`;

describe("sslOptionsFromUrl", () => {
	it("leaves ssl to the driver without certificate parameters", () => {
		expect(sslOptionsFromUrl(urlWith({ sslmode: "require" }))).toBeUndefined();
	});

	it("reads the CA and client certificate files named in the URL", () => {
		const ssl = sslOptionsFromUrl(
			urlWith({
				sslmode: "verify-full",
				sslrootcert: files.ca,
				sslcert: files.cert,
				sslkey: files.key,
			})
		);
		expect(ssl?.ca).toEqual(Buffer.from("ca-contents"));
		expect(ssl?.cert).toEqual(Buffer.from("cert-contents"));
		expect(ssl?.key).toEqual(Buffer.from("key-contents"));
		expect(ssl?.checkServerIdentity).toBeUndefined();
	});

	it("skips the host name check for verify-ca, as pg does", () => {
		const ssl = sslOptionsFromUrl(urlWith({ sslmode: "verify-ca", sslrootcert: files.ca }));
		expect(ssl?.checkServerIdentity?.("x", {} as never)).toBeUndefined();
		expect(ssl?.cert).toBeUndefined();
	});

	it("ignores certificate files when sslmode is disable", () => {
		expect(sslOptionsFromUrl(urlWith({ sslmode: "disable", sslrootcert: files.ca }))).toBeUndefined();
	});

	it("fails on an unreadable file so startup fails fast", () => {
		expect(() =>
			sslOptionsFromUrl(urlWith({ sslrootcert: join(directory, "missing.pem") }))
		).toThrow();
	});
});
