// Bun's file loader resolves media imports to the URL of the copied, hashed file. bun-types only
// types this (as `with { type: "file" }`) from TypeScript 7.1 on.
declare module "*.mp4" {
  const url: string;
  export default url;
}
