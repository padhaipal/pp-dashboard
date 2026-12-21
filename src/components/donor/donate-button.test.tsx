import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DonateButton } from "./donate-button";

function withTimeZone(timeZone: string) {
  const real = Intl.DateTimeFormat;
  vi.spyOn(Intl, "DateTimeFormat").mockImplementation(
    () => ({ resolvedOptions: () => ({ ...real().resolvedOptions(), timeZone }) }) as Intl.DateTimeFormat,
  );
}

function openDialog(timeZone: string) {
  withTimeZone(timeZone);
  render(<DonateButton className="" testId="donate" />);
  fireEvent.click(screen.getByTestId("donate"));
  return screen.getByRole("dialog");
}

describe("DonateButton", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("is closed until clicked", () => {
    render(<DonateButton className="" testId="donate" />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("preselects the country from the time zone and links to GDG in a new tab", () => {
    openDialog("Australia/Sydney");
    expect((screen.getByRole("radio", { name: /Australia/ }) as HTMLInputElement).checked).toBe(true);
    const link = screen.getByTestId("donate-continue");
    expect(link.getAttribute("href")).toBe("https://globaldevelopmentgroup.org/Donate?projectNum=J1286N&projectName=Lifteracy&region=AUS");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener");
  });

  it("lets the donor change country", () => {
    openDialog("Australia/Sydney");
    fireEvent.click(screen.getByRole("radio", { name: /United States/ }));
    expect(screen.getByTestId("donate-continue").getAttribute("href")).toBe("https://globaldevelopmentusa.org/Donate?projectNum=J1286N&projectName=Lifteracy");
  });

  it("preselects nothing outside the four countries until the donor chooses", () => {
    openDialog("Asia/Kolkata");
    for (const r of screen.getAllByRole("radio")) expect((r as HTMLInputElement).checked).toBe(false);
    expect(screen.getByTestId("donate-continue").getAttribute("href")).toBeNull();
    expect(screen.getByTestId("donate-continue").textContent).toBe("Choose a country to continue");
    fireEvent.click(screen.getByRole("radio", { name: /New Zealand/ }));
    expect(screen.getByTestId("donate-continue").getAttribute("href")).toContain("region=NZ");
  });

  it("says where the money goes and shows GDG's required statement", () => {
    const dialog = openDialog("Europe/London");
    expect(dialog.textContent).toContain("not to LIFTeracy Inc.");
    expect(screen.getByRole("radio", { name: /United Kingdom/ }).closest("label")?.textContent).toContain(
      "Global Development Group is a registered Scottish charity. Eligible UK donations qualify for Gift Aid.",
    );
    expect(screen.getByTestId("gdg-statement").textContent).toBe(
      "J1286N Lifteracy is an approved aid and development project of Global Development Group (ABN 57 102 400 993), an Australian DFAT-approved NGO that carries out quality humanitarian projects and provides long-term solutions to poverty. Australian donations for eligible development activities are tax-deductible. For more information, visit http://www.globaldevelopment.org.au.",
    );
  });

  it("closes on Escape, the close button and a click outside", () => {
    openDialog("UTC");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByTestId("donate"));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByTestId("donate"));
    fireEvent.click(screen.getByRole("dialog"));
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("dialog").parentElement!);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
