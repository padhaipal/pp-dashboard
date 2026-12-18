import { describe, expect, it } from "vitest";
import { GDG_REGIONS, gdgDonateUrl, guessRegion } from "./gdg-donate";

describe("gdgDonateUrl", () => {
  it("links Australia, New Zealand and the UK to GDG's main site with the region", () => {
    expect(gdgDonateUrl("AUS")).toBe("https://globaldevelopmentgroup.org/Donate?projectNum=J1286N&projectName=Lifteracy&region=AUS");
    expect(gdgDonateUrl("NZ")).toBe("https://globaldevelopmentgroup.org/Donate?projectNum=J1286N&projectName=Lifteracy&region=NZ");
    expect(gdgDonateUrl("UK")).toBe("https://globaldevelopmentgroup.org/Donate?projectNum=J1286N&projectName=Lifteracy&region=UK");
  });

  it("links the US to GDG USA's own site, with no region", () => {
    expect(gdgDonateUrl("USA")).toBe("https://globaldevelopmentusa.org/Donate?projectNum=J1286N&projectName=Lifteracy");
  });

  it("has one entry per region", () => {
    expect(GDG_REGIONS.map((r) => r.region)).toEqual(["AUS", "NZ", "UK", "USA"]);
  });
});

describe("guessRegion", () => {
  it.each([
    ["Australia/Sydney", "AUS"],
    ["Australia/Perth", "AUS"],
    ["Pacific/Auckland", "NZ"],
    ["Pacific/Chatham", "NZ"],
    ["Europe/London", "UK"],
    ["America/New_York", "USA"],
    ["America/Los_Angeles", "USA"],
    ["America/Indiana/Indianapolis", "USA"],
    ["Pacific/Honolulu", "USA"],
  ] as const)("%s → %s", (tz, region) => {
    expect(guessRegion(tz)).toBe(region);
  });

  it.each(["Asia/Kolkata", "America/Toronto", "Europe/Dublin", "UTC", "Not/A_Zone", ""])("%s → no guess", (tz) => {
    expect(guessRegion(tz)).toBeNull();
  });
});
