// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readSheet } from "read-excel-file/node";
import { MAX_CHILDREN, parseChildrenSheet } from "./children-sheet";

describe("parseChildrenSheet", () => {
  it("reads names, ages and numbers, skipping blank rows", () => {
    expect(
      parseChildrenSheet([
        ["Govt Primary School, Hatal"],
        ["S.No", " Name ", "AGE", "Home WhatsApp number"],
        [1, "Insha", 6, 9876543210],
        [null, null, null, null],
        [2, "रवि कुमार", "7 years", " 98765 43211 "],
        [3, "Meena", null, null],
        [4, "Ali", "six", null],
      ]),
    ).toEqual({
      children: [
        { name: "Insha", age: 6, home_phone: "9876543210" },
        { name: "रवि कुमार", age: 7, home_phone: "98765 43211" },
        { name: "Meena" },
        { name: "Ali", age: 0 },
      ],
    });
  });

  it("works without a phone column", () => {
    expect(parseChildrenSheet([["Age", "Student name"], [6, "Insha"]])).toEqual({ children: [{ name: "Insha", age: 6 }] });
  });

  it("explains missing headings, an empty list and a list that is too long", () => {
    expect(parseChildrenSheet([["Insha", 6]])).toHaveProperty("error", expect.stringContaining("headings"));
    expect(parseChildrenSheet([["Name", "Age"]])).toHaveProperty("error", expect.stringContaining("no children"));
    const many = Array.from({ length: MAX_CHILDREN + 1 }, () => ["A", 6]);
    expect(parseChildrenSheet([["Name", "Age"], ...many])).toHaveProperty("error", expect.stringContaining("301"));
  });

  it("the template we hand out has headings the parser finds", async () => {
    const rows = await readSheet("public/children-on-phone-template.xlsx");
    expect(parseChildrenSheet([...rows, ["Insha", 6, "9876543210"]])).toEqual({
      children: [{ name: "Insha", age: 6, home_phone: "9876543210" }],
    });
  });
});
