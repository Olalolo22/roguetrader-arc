/**
 * One-time setup for the real track record (run after the spike passes).
 *
 * Creates the "roguetrader-calls" publication and its "calls" collection from
 * YOUR key, then gives the SERVER key its own write pass. Prints the env lines
 * to paste into Vercel. Writes no test entries, so the record starts clean.
 *
 *   SUI_PRIVATE_KEY=... SERVER_SUI_PRIVATE_KEY=... npm run setup
 */

import {
	createCollection,
	createPublication,
	issuePublisherCap,
	KeypairAdapter,
	morseConfig,
	StorageMode,
} from "@arcadiasystems/morse-sdk";
import type { SuiAddress } from "@arcadiasystems/morse-sdk";
import { SuiGrpcClient } from "@mysten/sui/grpc";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";

const NETWORK = process.env.MORSE_NETWORK?.trim() === "mainnet" ? "mainnet" : "testnet";

function need(name: string): string {
	const v = process.env[name]?.trim();
	if (!v) {
		console.error(`${name} is not set (see .env.example)`);
		process.exit(1);
	}
	return v;
}

async function main() {
	const config = morseConfig({ network: NETWORK });
	const client = new SuiGrpcClient({ network: NETWORK, baseUrl: config.rpcUrl });
	const owner = new KeypairAdapter(Ed25519Keypair.fromSecretKey(need("SUI_PRIVATE_KEY")), client);
	const server = Ed25519Keypair.fromSecretKey(need("SERVER_SUI_PRIVATE_KEY"));
	const serverAddress = server.toSuiAddress() as SuiAddress;
	const slug = process.env.CALLS_SLUG?.trim() || "roguetrader-calls";

	console.log(`owner  ${owner.address}\nserver ${serverAddress}\nslug   ${slug}\n`);

	const pub = await createPublication(owner, config, { name: "RogueTrader calls", slug });
	console.log(`publication ${pub.publicationId}`);

	await createCollection(owner, config, {
		publicationId: pub.publicationId,
		publisherCapId: pub.publisherCapId,
		name: "calls",
		storageMode: StorageMode.Blob,
	});
	console.log('collection  "calls" (blob mode)');

	const cap = await issuePublisherCap(owner, config, {
		publicationId: pub.publicationId,
		ownerCapId: pub.ownerCapId,
		holder: serverAddress,
	});
	console.log(`server pass ${cap.publisherCapId}\n`);

	console.log("Paste into Vercel (and your local .env):\n");
	console.log(`MORSE_PUBLICATION_ID=${pub.publicationId}`);
	console.log(`VITE_MORSE_PUBLICATION_ID=${pub.publicationId}`);
	console.log(`MORSE_PUBLISHER_CAP_ID=${cap.publisherCapId}`);
	console.log("\nKeep these private, they're yours, not the server's:");
	console.log(`ownerCapId=${pub.ownerCapId}  (lets you revoke the server's pass)`);
}

main().catch((err) => {
	console.error("\nFAILED:", err instanceof Error ? `${err.name}: ${err.message}` : err);
	process.exit(1);
});
