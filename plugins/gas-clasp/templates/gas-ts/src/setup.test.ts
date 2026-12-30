import { expect, test } from "bun:test";
import { setupMessage } from "./setup";

test("実行した日時を文に入れる", () => {
  expect(setupMessage(new Date("2027-01-15T00:00:00Z"))).toBe("gas-clasp: 2027-01-15T00:00:00.000Z に動いた");
});
