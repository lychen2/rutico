import { expect, it } from "vite-plus/test";
import { sameDirectory } from "./ArticleFiles.ts";

it("compares canonical drive paths and refuses redirection and streams", () => {
  const real = "D:\\资料\\示例 用户";
  expect(sameDirectory("d:/资料/示例 用户", real, "win32")).toBe(true);
  for (const other of ["C:/资料/示例 用户", "D:资料", "D:/资料/示例 用户:stream", "//host/share", "D:/资料/别名"]) {
    expect(sameDirectory(other, real, "win32")).toBe(false);
  }
});
