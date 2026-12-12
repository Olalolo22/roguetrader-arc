/**
 * Morse spike for the Arc + Walrus Challenge.
 *
 * Answers one question before anything else gets built:
 *   Can RogueTrader lock a verdict on Walrus through Morse, then append the
 *   grade to the SAME record as a second version, and read both back intact?
 *
 * Steps (each prints PASS or stops with FAIL and the reason, no fallbacks):
 *   1. Create a throwaway publication on Sui testnet.
 *   2. Create a "calls" collection (blob mode).
 *   3. Write version 1: a sample verdict (addEntryFromBytes).
 *   4. Write version 2: a sample grade (uploadBlob + publishDirect).
 *   5. Read the entry back: it must have exactly 2 versions, and each must
 *      read back byte-for-byte equal through the Walrus aggregator.
 *   6. (Optional) Give a separate server key its own write pass and have it
 *      write a verdict, the way the real server will.
 *
 * Run:
 *   cd spikes/morse
 *   npm install
 *   cp .env.example .env   # fill in SUI_PRIVATE_KEY
 *   npm run spike
 *
 * Needs Node 22.18+ (runs TypeScript directly) and testnet SUI + WAL on the key.
 */

import { createHash } from "node:crypto";

import {
	addEntryFromBytes,
	createCollection,
	createPublication,
	DefaultWalrusWriteAdapter,
	HttpAggregatorReadAdapter,
	issuePublisherCap,
	KeypairAdapter,
	MorseError,
	morseConfig,
	publishDirect,
	RpcPublicationReader,
	StorageMode,
} from "@arcadiasystems/morse-sdk";
import type {
	PublicationId,
	PublisherCapId,
	Revision,
	SuiAddress,
} from "@arcadiasystems/morse-sdk";
import { SuiGrpcClient } from "@mysten/sui/grpc";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";

const NETWORK = process.env.MORSE_NETWORK?.trim() === "mainnet" ? "mainnet" : "testnet";
const COLLECTION = "calls";
const CONTENT_TYPE = "application/json";
// Testnet epochs are 1 day. 5 keeps spike data around long enough to show it.
const UPLOAD = { epochs: NETWORK === "mainnet" ? 1 : 5, deletable: true } as const;

// ---------- small helpers ----------

const enc = new TextEncoder();
const dec = new TextDecoder();

function sha256(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

function requireEnv(name: string): string {
	const v = process.env[name]?.trim();
	if (!v) {
		fail("setup", `${name} is not set. Copy .env.example to .env and fill it in.`);
	}
	return v as string;
}

function fail(step: string, reason: string, cause?: unknown): never {
	console.error(`\nFAIL at step "${step}": ${reason}`);
	if (cause instanceof MorseError) {
		console.error(`  ${cause.name}: ${cause.message}`);
	} else if (cause instanceof Error) {
		console.error(`  ${cause.name}: ${cause.message}`);
	} else if (cause !== undefined) {
		console.error(`  ${String(cause)}`);
	}
	console.error("\nPaste everything above this line back to Claude.");
	process.exit(1);
}

async function step<T>(name: string, fn: () => Promise<T>): Promise<T> {
	const started = Date.now();
	process.stdout.write(`- ${name} ... `);
	try {
		const out = await fn();
		console.log(`PASS (${((Date.now() - started) / 1000).toFixed(1)}s)`);
		return out;
	} catch (err) {
		console.log("FAIL");
		fail(name, "the call threw", err);
	}
}

/**
 * A fresh blob can take a few seconds to reach the aggregator. Retry a small,
 * fixed number of times and SAY so each time. If it still fails, it fails.
 */
async function readWithRetry(
	reader: HttpAggregatorReadAdapter,
	revision: Revision,
	label: string,
): Promise<Uint8Array> {
	const attempts = 4;
	for (let i = 1; i <= attempts; i++) {
		try {
			return await reader.readBlobRef(revision.blobRef);
		} catch (err) {
			if (i === attempts) throw err;
			const msg = err instanceof Error ? err.message : String(err);
			console.log(`\n    ${label}: read attempt ${i} failed (${msg}); retrying in 5s`);
			await new Promise((r) => setTimeout(r, 5_000));
		}
	}
	throw new Error("unreachable");
}

function walrusConfig(client: SuiGrpcClient) {
	const relay = process.env.WALRUS_UPLOAD_RELAY?.trim();
	if (!relay) return { network: NETWORK, suiClient: client };
	const host = relay === "1" ? `https://upload-relay.${NETWORK}.walrus.space` : relay;
	console.log(`(using Walrus upload relay ${host})`);
	return {
		network: NETWORK,
		suiClient: client,
		uploadRelay: { host, sendTip: { max: 10_000_000 } },
	};
}

// ---------- sample payloads (same shape the real app will write) ----------

function sampleVerdict(callId: string) {
	return {
		kind: "roguetrader.verdict",
		schema: 1,
		callId,
		createdAt: new Date().toISOString(),
		asset: "SUI",
		side: "Long",
		proposedLeverage: 10,
		cappedLeverage: 3,
		confidenceWithMemory: 41,
		confidenceWithout: 84,
		dangerLine: 0.7412,
		windowEndsAt: new Date(Date.now() + 6 * 3600_000).toISOString(),
		priceAtCall: 0.8123,
		priceSource: "spike-fixture (not a real price)",
		matchedMemoryIds: ["oct-navi-trap"],
		policyVersion: "spike",
		arcPaymentTx: null,
	};
}

function sampleGrade(callId: string) {
	return {
		kind: "roguetrader.grade",
		schema: 1,
		callId,
		outcome: "survived",
		samplesCount: 24,
		worstPrice: 0.7701,
		priceSource: "spike-fixture (not a real price)",
		brierWithMemory: 0.3481,
		brierWithout: 0.0256,
		gradedAt: new Date().toISOString(),
	};
}

// ---------- main ----------

async function main() {
	console.log(`RogueTrader x Morse spike (Sui/Walrus ${NETWORK})\n`);

	const config = morseConfig({ network: NETWORK });
	const client = new SuiGrpcClient({ network: NETWORK, baseUrl: config.rpcUrl });

	let keypair: Ed25519Keypair;
	try {
		keypair = Ed25519Keypair.fromSecretKey(requireEnv("SUI_PRIVATE_KEY"));
	} catch (err) {
		fail("setup", "SUI_PRIVATE_KEY is not a valid Ed25519 key (expected suiprivkey1...)", err);
	}
	const adapter = new KeypairAdapter(keypair, client);
	const reader = RpcPublicationReader.fromMorseConfig(config, client);
	const walrus = DefaultWalrusWriteAdapter.fromConfig(walrusConfig(client), keypair);
	const aggregator = HttpAggregatorReadAdapter.fromMorseConfig(config, client);

	console.log(`owner address: ${adapter.address}`);
	console.log(`morse package: ${config.packageId}\n`);

	const slug =
		process.env.SPIKE_SLUG?.trim() || `roguetrader-spike-${Date.now().toString(36)}`;

	// 1
	const pub = await step(`create publication "${slug}"`, () =>
		createPublication(adapter, config, { name: "RogueTrader calls (spike)", slug }),
	);
	const publicationId: PublicationId = pub.publicationId;
	const publisherCapId: PublisherCapId = pub.publisherCapId;

	// 2
	await step(`create collection "${COLLECTION}" (blob mode)`, () =>
		createCollection(adapter, config, {
			publicationId,
			publisherCapId,
			name: COLLECTION,
			storageMode: StorageMode.Blob,
		}),
	);

	// 3
	const callId = `spike-${Date.now().toString(36)}`;
	const v1Bytes = enc.encode(JSON.stringify(sampleVerdict(callId)));
	const v1 = await step("write version 1 (verdict)", () =>
		addEntryFromBytes(adapter, config, {
			walrus,
			publicationId,
			publisherCapId,
			collectionName: COLLECTION,
			name: callId,
			bytes: v1Bytes,
			contentType: CONTENT_TYPE,
			upload: UPLOAD,
		}),
	);

	// 4
	const v2Bytes = enc.encode(JSON.stringify(sampleGrade(callId)));
	const v2Blob = await step("upload version 2 blob (grade)", () =>
		walrus.uploadBlob(v2Bytes, UPLOAD),
	);
	const v2 = await step("append version 2 to the same entry (publishDirect)", () =>
		publishDirect(adapter, config, {
			publicationId,
			publisherCapId,
			collectionName: COLLECTION,
			entryId: v1.entryId,
			blobObjectId: v2Blob.blobObjectId,
			contentType: CONTENT_TYPE,
		}),
	);

	// 5
	const entry = await step("read the entry back", () =>
		reader.getEntry(publicationId, COLLECTION, v1.entryId),
	);
	if (entry.revisions.length !== 2) {
		fail(
			"check versions",
			`expected 2 versions on entry ${v1.entryId}, found ${entry.revisions.length}`,
		);
	}
	const [r0, r1] = entry.revisions as [Revision, Revision];
	if (r0.encrypted || r1.encrypted) {
		fail("check versions", "a version came back encrypted; both should be public");
	}

	const got0 = await step("read version 1 bytes via aggregator", () =>
		readWithRetry(aggregator, r0, "version 1"),
	);
	const got1 = await step("read version 2 bytes via aggregator", () =>
		readWithRetry(aggregator, r1, "version 2"),
	);
	if (sha256(got0) !== sha256(v1Bytes)) {
		fail("compare version 1", "bytes read back differ from what was written");
	}
	if (sha256(got1) !== sha256(v2Bytes)) {
		fail("compare version 2", "bytes read back differ from what was written");
	}
	console.log("- version 1 and 2 match byte-for-byte ... PASS");
	console.log(`    v1 sha256 ${sha256(v1Bytes)}`);
	console.log(`    v2 sha256 ${sha256(v2Bytes)}`);
	console.log(`    v1 reads back as: ${dec.decode(got0).slice(0, 80)}...`);

	// 6 (optional)
	let serverCapId: PublisherCapId | null = null;
	let serverEntryId: number | null = null;
	const serverKey = process.env.SERVER_SUI_PRIVATE_KEY?.trim();
	if (serverKey) {
		let serverPair: Ed25519Keypair;
		try {
			serverPair = Ed25519Keypair.fromSecretKey(serverKey);
		} catch (err) {
			fail("server key", "SERVER_SUI_PRIVATE_KEY is not a valid Ed25519 key", err);
		}
		const serverAdapter = new KeypairAdapter(serverPair, client);
		const serverAddress = serverAdapter.address as SuiAddress;
		const issued = await step(`give server ${serverAddress.slice(0, 10)}... its own write pass`, () =>
			issuePublisherCap(adapter, config, {
				publicationId,
				ownerCapId: pub.ownerCapId,
				holder: serverAddress,
			}),
		);
		serverCapId = issued.publisherCapId;
		const serverWalrus = DefaultWalrusWriteAdapter.fromConfig(walrusConfig(client), serverPair);
		const serverCallId = `spike-server-${Date.now().toString(36)}`;
		const written = await step("server writes a verdict with its own pass", () =>
			addEntryFromBytes(serverAdapter, config, {
				walrus: serverWalrus,
				publicationId,
				publisherCapId: issued.publisherCapId,
				collectionName: COLLECTION,
				name: serverCallId,
				bytes: enc.encode(JSON.stringify(sampleVerdict(serverCallId))),
				contentType: CONTENT_TYPE,
				upload: UPLOAD,
			}),
		);
		serverEntryId = written.entryId;
	} else {
		console.log("- server write pass ... SKIPPED (SERVER_SUI_PRIVATE_KEY not set)");
	}

	console.log("\nALL PASS. Paste this block back to Claude:\n");
	console.log(
		JSON.stringify(
			{
				network: NETWORK,
				morsePackageId: config.packageId,
				publicationId,
				slug,
				ownerCapId: pub.ownerCapId,
				publisherCapId,
				collection: COLLECTION,
				entryId: v1.entryId,
				v1: { revisionId: v1.revisionId, digest: v1.digest, sha256: sha256(v1Bytes) },
				v2: { revisionId: v2.revisionId, digest: v2.digest, sha256: sha256(v2Bytes) },
				serverCapId,
				serverEntryId,
			},
			null,
			2,
		),
	);
}

main().catch((err) => fail("unexpected", "uncaught error", err));
