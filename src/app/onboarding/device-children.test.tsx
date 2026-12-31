import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DeviceChildren } from "./device-children";

const readSheet = vi.hoisted(() => vi.fn());
vi.mock("read-excel-file/browser", () => ({ readSheet }));

const ROW = {
  id: "c1",
  name: "Insha",
  age: 6,
  home_phone: null as string | null,
  home_status: "none",
  home_account_name: null as string | null,
  level: 3,
  aser_level: 2,
  school_messages: 12,
  home_messages: 0,
  last_used_at: null,
  reading_now: true,
};

function mockApi(children: unknown[], post: { status: number; body: unknown } = { status: 200, body: {} }) {
  const fn = vi.fn(async (_url: string, init?: RequestInit) => {
    const get = (init?.method ?? "GET") === "GET";
    const status = get ? 200 : post.status;
    return {
      ok: status < 300,
      status,
      json: async () => (get ? { teacher: null, children } : post.body),
    } as unknown as Response;
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}
const writes = (fn: ReturnType<typeof mockApi>) =>
  fn.mock.calls
    .filter(([, init]) => init && init.method !== "GET")
    .map(([url, init]) => [init!.method, url, init!.body ? JSON.parse(init!.body as string) : undefined]);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("DeviceChildren", () => {
  it("shows each child's level, test result and use", async () => {
    mockApi([ROW]);
    render(<DeviceChildren deviceId="d1" fieldDevice={false} />);
    expect(await screen.findByText("Insha")).toBeTruthy();
    expect(screen.getByText("Words")).toBeTruthy();
    expect(screen.getByText("12 / 0")).toBeTruthy();
    expect(screen.getByText("reading now")).toBeTruthy();
  });

  it("uploads the sheet and lists the rows that need attention", async () => {
    const fn = mockApi([], {
      status: 200,
      body: {
        removed: 0,
        results: [
          { name: "Insha", status: "added", home: null },
          { name: "Ravi", status: "error", home: null, error: "Age is missing" },
        ],
      },
    });
    readSheet.mockResolvedValue([["Name", "Age"], ["Insha", 6], ["Ravi", null]]);
    render(<DeviceChildren deviceId="d1" fieldDevice />);
    const input = await screen.findByLabelText("Upload an Excel list");
    fireEvent.change(input, { target: { files: [new File(["x"], "children.xlsx")] } });
    expect(await screen.findByText(/2 children in the file/)).toBeTruthy();
    expect(writes(fn)).toEqual([]); // nothing is sent before the button
    fireEvent.change(screen.getByLabelText(/Teacher's WhatsApp number/), { target: { value: "9876500000" } });
    fireEvent.click(screen.getByText("Add these children"));
    expect(await screen.findByText(/1 added, 0 already on the phone/)).toBeTruthy();
    expect(screen.getByText(/Age is missing/)).toBeTruthy();
    expect(writes(fn)).toEqual([
      [
        "POST",
        "/api/proxy/device-children/d1/import",
        { children: [{ name: "Insha", age: 6 }, { name: "Ravi" }], replace: false, teacher_phone: "9876500000" },
      ],
    ]);
  });

  it("says so when the file cannot be read", async () => {
    mockApi([]);
    readSheet.mockRejectedValue(new Error("not a zip"));
    render(<DeviceChildren deviceId="d1" fieldDevice={false} />);
    fireEvent.change(await screen.findByLabelText("Upload an Excel list"), {
      target: { files: [new File(["x"], "children.xls")] },
    });
    expect(await screen.findByText(/could not be read/)).toBeTruthy();
  });

  it("joins a home account only after a second click naming both", async () => {
    const fn = mockApi([{ ...ROW, home_phone: "919876543210", home_status: "confirm", home_account_name: "इंशा" }]);
    render(<DeviceChildren deviceId="d1" fieldDevice={false} />);
    fireEvent.click(await screen.findByText("Join…"));
    expect(writes(fn)).toEqual([]);
    expect(screen.getByText(/Is Insha at school the same child as इंशा at home/)).toBeTruthy();
    fireEvent.click(screen.getByText("Yes, join them"));
    await waitFor(() =>
      expect(writes(fn)).toEqual([
        ["POST", "/api/proxy/device-children/d1/c1/link-home", { home_phone: "919876543210", join: true }],
      ]),
    );
  });

  it("a typed number is only saved, never joined", async () => {
    const fn = mockApi([ROW]);
    render(<DeviceChildren deviceId="d1" fieldDevice={false} />);
    fireEvent.change(await screen.findByLabelText("Home number for Insha"), { target: { value: "9876543210" } });
    fireEvent.click(screen.getByText("Save"));
    await waitFor(() =>
      expect(writes(fn)).toEqual([
        ["POST", "/api/proxy/device-children/d1/c1/link-home", { home_phone: "9876543210", join: false }],
      ]),
    );
  });

  it("takes a child off the list, and shows the server's reason when it cannot", async () => {
    const fn = mockApi([ROW], { status: 404, body: { message: "Not a field device or teacher phone" } });
    render(<DeviceChildren deviceId="d1" fieldDevice={false} />);
    fireEvent.click(await screen.findByLabelText("Take Insha off this phone"));
    expect(await screen.findByText(/Not a field device or teacher phone/)).toBeTruthy();
    expect(writes(fn)).toEqual([["DELETE", "/api/proxy/device-children/d1/c1", undefined]]);
  });
});
