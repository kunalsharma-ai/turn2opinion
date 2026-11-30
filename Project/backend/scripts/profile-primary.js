// Marks the primary ("About you") profiles of one panel with Profile.primary = true, so the member area can read
// the flag instead of its built-in slug list. Members complete every primary profile first; then every other
// profile unlocks together. Profiles are shown in Profile.sortOrder (lowest first).
//
//   mongodb=<connection string> node scripts/profile-primary.js --origin www.turn2opinion.com            # dry run
//   mongodb=<connection string> node scripts/profile-primary.js --origin www.turn2opinion.com --apply    # write
//   mongodb=<connection string> node scripts/profile-primary.js --origin www.turn2opinion.com --undo     # remove the flag again
//
//   --slugs basic,educational,financial,professional   the primary slugs (this is the default)
//
// Only the `primary` field changes. Names, slugs, pages and sortOrder are never touched. A profile with no flag
// works as before (the member area treats the default slugs as primary), so --undo is always safe.
import mongoose from "mongoose";

const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const has = (k) => process.argv.includes(k);
const origin = arg("--origin");
const slugs = (arg("--slugs") || "basic,educational,financial,professional").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

if (!process.env.mongodb || !origin) {
    console.error("Usage: mongodb=<connection string> node scripts/profile-primary.js --origin <host> [--apply | --undo] [--slugs a,b,c]");
    process.exit(1);
}

await mongoose.connect(process.env.mongodb);
const col = mongoose.connection.db.collection("Profile");
const list = await col.find({ origin, isDeleted: { $ne: true } }, { projection: { slug: 1, category: 1, sortOrder: 1, primary: 1 } }).sort({ category: 1, sortOrder: 1 }).toArray();
for (const p of list) {
    const want = slugs.includes(p.slug);
    console.log(`${String(p.category).padEnd(6)} ${String(p.sortOrder ?? "-").padStart(3)}  ${p.slug.padEnd(36)} primary: ${p.primary ?? "(not set)"}${want ? "  <- primary" : ""}`);
}
if (has("--undo")) {
    const r = await col.updateMany({ origin, primary: { $exists: true } }, { $unset: { primary: "" } });
    console.log(`Removed the flag from ${r.modifiedCount} profile(s).`);
} else if (has("--apply")) {
    const a = await col.updateMany({ origin, slug: { $in: slugs } }, { $set: { primary: true } });
    const b = await col.updateMany({ origin, slug: { $nin: slugs } }, { $set: { primary: false } });
    console.log(`Marked ${a.modifiedCount} profile(s) primary and ${b.modifiedCount} not primary.`);
} else {
    console.log("Dry run: nothing written. Add --apply to write.");
}
await mongoose.disconnect();
