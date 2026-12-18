export const palette = [
  ["Красный", "#FF0000"], ["Зелёный", "#00FF00"],
  ["Синий", "#0000FF"], ["Жёлтый", "#FFFF00"], ["Чёрный", "#000000"]
] as const;
export const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const validCode = (key: unknown): key is string => typeof key === "string" && /^[0-9A-HJKMNP-TV-Z]{16}$/.test(key);
export const validColor = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n < palette.length;
export type Snapshot = {
  color: number; revision: number; command: string; online: boolean;
  offer?: string; answer?: string;
};