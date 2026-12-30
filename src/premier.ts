import emojiIds from "./premier-emojis.json";

const ids: Record<string, string> = emojiIds;

function emoji(name: string): string {
  return `<:${name}:${ids[name]}>`;
}

export function formatPremierRating(rating: number): string {
  if (!Number.isSafeInteger(rating) || rating < 0) return `//${rating}`;
  const tier = Math.min(Math.floor(rating / 5000), 6);
  const digits = String(rating);
  let result = emoji(`brs${tier}_slash`);
  // Each pair shares one Discord emoji. A trailing single uses its left half.
  for (let i = 0; i < digits.length; i += 2) {
    result += emoji(`brd${tier}_${digits.slice(i, i + 2)}`);
  }
  return result;
}
