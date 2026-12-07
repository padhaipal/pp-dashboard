import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { OnboardingConsole } from "./onboarding-console";

const GEO = {
  id: "g1",
  type: "school",
  code: "S001",
  name: "Govt Primary School",
  status: "operational",
  parent_name: "Block A",
};

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

const EXISTING = {
  id: "u1",
  external_id: "919876543210",
  name: "Asha",
  role: "education_official",
  role_title: "Teacher",
  staff_notes: null,
  geo_entity_id: "g1",
  geo_entity_name: "Govt Primary School",
  geo_entity_type: "school",
  deleted_at: null,
  link: "https://wa.me/1234567890?text=hi",
};

// Routes geo search to a fixed hit, the phone lookup to `lookup` (default:
// no existing user) and staff-create / PATCH users/:id to `create`.
function mockFetch(create: { status: number; body: unknown }, lookup: unknown[] = []) {
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url.startsWith("/api/proxy/geo-entities/search")) return jsonResponse(200, [GEO]);
    if (url.startsWith("/api/proxy/users/lookup")) return jsonResponse(200, lookup);
    if (url === "/api/proxy/users/staff-create" && init?.method === "POST") {
      return jsonResponse(create.status, create.body);
    }
    if (url === "/api/proxy/users/u1" && init?.method === "PATCH") {
      return jsonResponse(create.status, create.body);
    }
    return jsonResponse(404, { message: `unmocked ${url}` });
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

async function fillAndSubmit(beforeSubmit?: () => void) {
  render(<OnboardingConsole />);
  fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Asha" } });
  fireEvent.change(screen.getByLabelText("WhatsApp number"), { target: { value: "9876543210" } });
  fireEvent.change(screen.getByLabelText("Geo entity search"), { target: { value: "Govt" } });
  // Debounced 300 ms, then the mocked search result row appears.
  fireEvent.click(await screen.findByText(/Govt Primary School · school · S001 · Block A/));
  beforeSubmit?.();
  fireEvent.click(screen.getByRole("button", { name: "Create user" }));
}

describe("OnboardingConsole create tab", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders the link on 201", async () => {
    const link = "https://wa.me/1234567890?text=hi";
    const fetchMock = mockFetch({
      status: 201,
      body: { user: { id: "u1", external_id: "919876543210", name: "Asha" }, link },
    });

    await fillAndSubmit();

    expect(await screen.findByText("Created. Send this link to Asha:")).toBeDefined();
    expect(screen.getByDisplayValue(link)).toBeDefined();

    const createCall = fetchMock.mock.calls.find(([u]) => u === "/api/proxy/users/staff-create");
    expect(createCall).toBeDefined();
    expect(JSON.parse(createCall![1]!.body as string)).toEqual({
      name: "Asha",
      external_id: "919876543210",
      geo_entity_id: "g1",
      role_title: "Teacher",
    });
    // Form reset after success.
    expect((screen.getByLabelText("Full name") as HTMLInputElement).value).toBe("");
  });

  it("renders the server message on 409", async () => {
    mockFetch({
      status: 409,
      body: { statusCode: 409, message: "phone already registered", error: "Conflict" },
    });

    await fillAndSubmit();

    expect(await screen.findByText("Not created — phone already registered")).toBeDefined();
  });

  it("shows 'WhatsApp number required' when the number is left blank", async () => {
    mockFetch({ status: 201, body: {} });
    render(<OnboardingConsole />);
    fireEvent.blur(screen.getByLabelText("WhatsApp number"));
    expect(screen.getByText("WhatsApp number required")).toBeDefined();
    expect((screen.getByRole("button", { name: "Create user" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("OnboardingConsole update mode", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("switches to update when the number belongs to a staff user and PATCHes only filled fields", async () => {
    const fetchMock = mockFetch({ status: 200, body: { id: "u1" } }, [EXISTING]);
    render(<OnboardingConsole />);
    fireEvent.change(screen.getByLabelText("WhatsApp number"), { target: { value: "9876543210" } });

    // Debounced lookup → existing-user notice and relabelled button.
    expect(await screen.findByText(/Existing user: Asha · Teacher · Govt Primary School/)).toBeDefined();
    const button = screen.getByRole("button", { name: "Update user" }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);

    fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "Prefers Hindi" } });
    fireEvent.click(button);

    expect(await screen.findByText("Updated. Send this link to Asha:")).toBeDefined();
    expect(screen.getByDisplayValue(EXISTING.link)).toBeDefined();

    const patchCall = fetchMock.mock.calls.find(([u, init]) => u === "/api/proxy/users/u1" && init?.method === "PATCH");
    expect(patchCall).toBeDefined();
    expect(JSON.parse(patchCall![1]!.body as string)).toEqual({ new_staff_notes: "Prefers Hindi" });
    expect(fetchMock.mock.calls.find(([u]) => u === "/api/proxy/users/staff-create")).toBeUndefined();
    expect((screen.getByLabelText("WhatsApp number") as HTMLInputElement).value).toBe("");
  });

  it("promotes a student: PATCH carries role plus the filled fields, and needs a geo entity", async () => {
    const student = { ...EXISTING, name: null, role: "student", role_title: null, geo_entity_id: null, geo_entity_name: null, geo_entity_type: null };
    const fetchMock = mockFetch({ status: 200, body: { id: "u1" } }, [student]);
    render(<OnboardingConsole />);
    fireEvent.change(screen.getByLabelText("WhatsApp number"), { target: { value: "9876543210" } });

    expect(await screen.findByText(/Existing learner: \(no name\) \(student\)/)).toBeDefined();
    const button = screen.getByRole("button", { name: "Promote to staff" }) as HTMLButtonElement;
    // No geo entity and no name yet → cannot submit.
    expect(button.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Asha" } });
    fireEvent.change(screen.getByLabelText("Geo entity search"), { target: { value: "Govt" } });
    fireEvent.click(await screen.findByText(/Govt Primary School · school · S001 · Block A/));
    expect(button.disabled).toBe(false);
    fireEvent.click(button);

    expect(await screen.findByText("Promoted. Send this link to Asha:")).toBeDefined();
    const patchCall = fetchMock.mock.calls.find(([u, init]) => u === "/api/proxy/users/u1" && init?.method === "PATCH");
    expect(JSON.parse(patchCall![1]!.body as string)).toEqual({
      role: "education_official",
      name: "Asha",
      new_geo_entity_id: "g1",
      new_role_title: "Teacher",
    });
    expect(fetchMock.mock.calls.find(([u]) => u === "/api/proxy/users/staff-create")).toBeUndefined();
  });

  it("treats a null role as a student to promote", async () => {
    mockFetch({ status: 200, body: { id: "u1" } }, [{ ...EXISTING, role: null, name: "Ravi" }]);
    render(<OnboardingConsole />);
    fireEvent.change(screen.getByLabelText("WhatsApp number"), { target: { value: "9876543210" } });

    expect(await screen.findByText(/Existing learner: Ravi \(student\)/)).toBeDefined();
    expect(screen.getByRole("button", { name: "Promote to staff" })).toBeDefined();
  });

  it("refuses dev/admin numbers", async () => {
    mockFetch({ status: 200, body: {} }, [{ ...EXISTING, role: "dev", name: "David" }]);
    render(<OnboardingConsole />);
    fireEvent.change(screen.getByLabelText("WhatsApp number"), { target: { value: "9876543210" } });

    expect(await screen.findByText(/belongs to a dev account \(David\) and cannot be managed here/)).toBeDefined();
    expect((screen.getByRole("button", { name: "Create user" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("re-checks the number on submit, so a missed lookup still updates instead of creating", async () => {
    // Lookup mocked empty until submit time: simulates the debounced lookup
    // never having run for this number.
    let armed = false;
    const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input.toString();
      if (url.startsWith("/api/proxy/geo-entities/search")) return jsonResponse(200, [GEO]);
      if (url.startsWith("/api/proxy/users/lookup")) return jsonResponse(200, armed ? [EXISTING] : []);
      if (url === "/api/proxy/users/u1" && init?.method === "PATCH") return jsonResponse(200, { id: "u1" });
      return jsonResponse(404, { message: `unmocked ${url}` });
    });
    vi.stubGlobal("fetch", fn);
    await fillAndSubmit(() => {
      armed = true;
    });
    expect(await screen.findByText("Updated. Send this link to Asha:")).toBeDefined();
    expect(fn.mock.calls.find(([u]) => u === "/api/proxy/users/staff-create")).toBeUndefined();
  });

  it("refuses to update a deactivated user and points up the hierarchy", async () => {
    mockFetch({ status: 200, body: {} }, [{ ...EXISTING, deleted_at: "2026-01-01T00:00:00Z" }]);
    render(<OnboardingConsole />);
    fireEvent.change(screen.getByLabelText("WhatsApp number"), { target: { value: "9876543210" } });

    expect(await screen.findByText(/deactivated account \(Asha\)/)).toBeDefined();
    expect(screen.getByText(/next level up the LIFTeracy hierarchy/)).toBeDefined();
    expect((screen.getByRole("button", { name: "Create user" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("Find tab — staff table", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });
  const TEACHER = { ...EXISTING, geo_code: "09270904601", students: 8, share_link: "https://dashboard.padhaipal.com/r/919876543210", link: "https://dashboard.padhaipal.com/d/u1" };
  const BEO = { ...EXISTING, id: "u2", name: "Ravi", role_title: "BEO", geo_entity_type: "block", geo_entity_name: "KAKORI", geo_code: "092711", students: 87, share_link: null, link: "https://dashboard.padhaipal.com/d/u2", external_id: "919800000002" };

  it("lists every staff account on open (no search needed), searches, pages, and saves a note on blur", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        calls.push({ url, init });
        if (url.startsWith("/api/proxy/users/staff?")) {
          const q = new URLSearchParams(url.split("?")[1]);
          const rows = q.get("q") === "kak" ? [BEO] : [TEACHER, BEO];
          return jsonResponse(200, { total: q.get("q") === "kak" ? 1 : 250, offset: Number(q.get("offset")), limit: 100, rows });
        }
        if (url === "/api/proxy/users/u1" && init?.method === "PATCH") return jsonResponse(200, {});
        return jsonResponse(404, { message: `unmocked ${url}` });
      }),
    );
    render(<OnboardingConsole />);
    fireEvent.click(screen.getByRole("tab", { name: "Find" }));
    const rows = await screen.findAllByTestId("staff-row");
    expect(rows).toHaveLength(2);
    expect(calls[0].url).toBe("/api/proxy/users/staff?q=&offset=0&limit=100");
    // name, students, mobile, UDISE code, dashboard + share links (teachers only), note
    expect(rows[0].textContent).toContain("Asha");
    // the geo entity type column
    expect(within(rows[0]).getByTestId("staff-type").textContent).toBe("school");
    expect(within(rows[1]).getByTestId("staff-type").textContent).toBe("block");
    expect(rows[0].textContent).toContain("8");
    expect(rows[0].textContent).toContain("919876543210");
    expect(rows[0].textContent).toContain("09270904601");
    expect(within(rows[0]).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual([TEACHER.link, TEACHER.share_link]);
    expect(within(rows[1]).getAllByRole("link")).toHaveLength(1);
    expect(screen.getByTestId("staff-range").textContent).toBe("1–2 of 250");
    // next page
    fireEvent.click(screen.getByRole("button", { name: "Next →" }));
    await waitFor(() => expect(calls.some((c) => c.url.includes("offset=100"))).toBe(true));
    // search (by block name) resets to the first page
    fireEvent.change(screen.getByLabelText("Staff search"), { target: { value: "kak" } });
    await waitFor(() => expect(calls.some((c) => c.url === "/api/proxy/users/staff?q=kak&offset=0&limit=100")).toBe(true));
    await waitFor(() => expect(screen.getAllByTestId("staff-row")).toHaveLength(1));
    // clear the search → everyone again; edit Asha's note
    fireEvent.change(screen.getByLabelText("Staff search"), { target: { value: "" } });
    await waitFor(() => expect(screen.getAllByTestId("staff-row")).toHaveLength(2));
    const note = screen.getByLabelText("Notes for Asha");
    fireEvent.change(note, { target: { value: "called 3 Oct" } });
    fireEvent.blur(note);
    await waitFor(() => expect(calls.some((c) => c.url === "/api/proxy/users/u1" && c.init?.method === "PATCH")).toBe(true));
    const patch = calls.find((c) => c.url === "/api/proxy/users/u1" && c.init?.method === "PATCH")!;
    expect(JSON.parse(String(patch.init!.body))).toEqual({ new_staff_notes: "called 3 Oct" });
  });

  it("WhatsApp message column: Generate asks pp-sketch for the teacher's class / the official's geo entity, shows a one-line preview with Copy and Again; Generate all runs every eligible row; deactivated rows get none", async () => {
    const gone = { ...BEO, id: "u3", name: "Old", deleted_at: "2026-01-01T00:00:00Z", link: "https://dashboard.padhaipal.com/d/u3", external_id: "919800000003" };
    const calls: string[] = [];
    let n = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        if (url.startsWith("/api/proxy/users/staff?")) return jsonResponse(200, { total: 3, offset: 0, limit: 100, rows: [TEACHER, BEO, gone] });
        const m = url.match(/^\/api\/proxy\/geo-entities\/([^/]+)\/share-message$/);
        if (m) return jsonResponse(200, { message: `संदेश ${++n} · ${m[1]}\nदूसरी पंक्ति`, model: "claude-haiku-5-5", generated_at: "2026-10-13T00:00:00.000Z" });
        return jsonResponse(404, { message: `unmocked ${url}` });
      }),
    );
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    render(<OnboardingConsole />);
    fireEvent.click(screen.getByRole("tab", { name: "Find" }));
    const rows = await screen.findAllByTestId("staff-row");
    expect(screen.getByText("WhatsApp message")).toBeDefined();
    // the teacher's message is for their class (their user id); the BEO's for their block; a deactivated account gets no button
    expect(within(rows[0]).getByTestId("message-generate")).toBeDefined();
    expect(within(rows[2]).queryByTestId("message-generate")).toBeNull();
    expect(within(rows[2]).getByTestId("message-cell").textContent).toBe("—");
    fireEvent.click(within(rows[0]).getByTestId("message-generate"));
    expect(within(rows[0]).getByTestId("message-loading")).toBeDefined();
    await waitFor(() => expect(within(rows[0]).getByTestId("message-preview")).toBeDefined());
    expect(calls).toContain("/api/proxy/geo-entities/u1/share-message");
    // one line, full text on hover, copied in full
    const preview = within(rows[0]).getByTestId("message-preview");
    expect(preview.textContent).toBe("संदेश 1 · u1 दूसरी पंक्ति");
    expect(preview.getAttribute("title")).toBe("संदेश 1 · u1\nदूसरी पंक्ति");
    fireEvent.click(within(rows[0]).getByTestId("message-copy"));
    expect(writeText).toHaveBeenCalledWith("संदेश 1 · u1\nदूसरी पंक्ति");
    await waitFor(() => expect(within(rows[0]).getByTestId("message-copy").textContent).toBe("Copied"));
    // Again rewrites that row only
    fireEvent.click(within(rows[0]).getByTestId("message-again"));
    await waitFor(() => expect(within(rows[0]).getByTestId("message-preview").textContent).toContain("संदेश 2"));
    expect(within(rows[1]).getByTestId("message-generate")).toBeDefined();
    // Generate all: the BEO's block too (the teacher's is rewritten), never the deactivated row
    fireEvent.click(screen.getByTestId("message-generate-all"));
    await waitFor(() => expect(within(rows[1]).getByTestId("message-preview")).toBeDefined());
    await waitFor(() => expect(within(rows[0]).getByTestId("message-preview").textContent).not.toContain("संदेश 2"));
    expect(calls).toContain("/api/proxy/geo-entities/092711-block/share-message".replace("092711-block", BEO.geo_entity_id));
    expect(calls.filter((u) => u.includes("/share-message"))).toHaveLength(4);
    expect(within(rows[2]).getByTestId("message-cell").textContent).toBe("—");
  });
});

describe("OnboardingConsole field devices", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const DEVICE = {
    ...EXISTING,
    id: "u1",
    name: "Field device 3210",
    role: "field_device",
    role_title: null,
    geo_entity_id: null,
    geo_entity_name: null,
    geo_entity_type: null,
  };

  function pickFieldDevice() {
    render(<OnboardingConsole />);
    fireEvent.click(screen.getByRole("radio", { name: "Field device" }));
  }

  const bodyOf = (fetchMock: ReturnType<typeof mockFetch>, url: string) => {
    const call = fetchMock.mock.calls.find(([u, init]) => u === url && init?.method !== undefined);
    expect(call).toBeDefined();
    return JSON.parse(call![1]!.body as string);
  };

  it("defaults to Staff and shows every staff field", () => {
    render(<OnboardingConsole />);
    expect((screen.getByRole("radio", { name: "Staff" }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByLabelText("Full name")).toBeDefined();
    expect(screen.getByLabelText("Geo entity search")).toBeDefined();
    expect(screen.getByLabelText("Role")).toBeDefined();
  });

  it("Field device hides name, geo entity and role; the number alone creates it", async () => {
    const fetchMock = mockFetch({ status: 201, body: { user: DEVICE, link: "https://x/unused" } });
    pickFieldDevice();
    expect(screen.queryByLabelText("Full name")).toBeNull();
    expect(screen.queryByLabelText("Geo entity search")).toBeNull();
    expect(screen.queryByLabelText("Role")).toBeNull();
    expect(screen.getByLabelText("Notes")).toBeDefined();

    const submit = screen.getByRole("button", { name: "Create user" }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("WhatsApp number"), { target: { value: "9876543210" } });
    expect(submit.disabled).toBe(false);
    fireEvent.click(submit);

    expect(await screen.findByText(/Created field device Field device 3210/)).toBeDefined();
    // no dashboard link to send
    expect(screen.queryByDisplayValue("https://x/unused")).toBeNull();
    expect(bodyOf(fetchMock, "/api/proxy/users/staff-create")).toEqual({
      role: "field_device",
      external_id: "919876543210",
    });
  });

  it("sends notes when given, and never a name / geo / role typed before switching type", async () => {
    const fetchMock = mockFetch({ status: 201, body: { user: DEVICE, link: "l" } });
    render(<OnboardingConsole />);
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Asha" } });
    fireEvent.change(screen.getByLabelText("Role"), { target: { value: "Teacher" } });
    fireEvent.click(screen.getByRole("radio", { name: "Field device" }));
    fireEvent.change(screen.getByLabelText("WhatsApp number"), { target: { value: "9876543210" } });
    fireEvent.change(screen.getByLabelText("Notes"), { target: { value: " phone 3 " } });
    fireEvent.click(screen.getByRole("button", { name: "Create user" }));
    await screen.findByText(/Created field device/);
    expect(bodyOf(fetchMock, "/api/proxy/users/staff-create")).toEqual({
      role: "field_device",
      external_id: "919876543210",
      staff_notes: "phone 3",
    });
  });

  it("renders the server message when the create is refused", async () => {
    mockFetch({ status: 409, body: { message: "User with this phone already exists" } });
    pickFieldDevice();
    fireEvent.change(screen.getByLabelText("WhatsApp number"), { target: { value: "9876543210" } });
    fireEvent.click(screen.getByRole("button", { name: "Create user" }));
    expect(await screen.findByText("Not created — User with this phone already exists")).toBeDefined();
  });

  it.each([
    ["a learner", { ...EXISTING, role: "student", role_title: null }],
    ["a staff user", EXISTING],
  ])("converts %s: warns about the wipe, PATCHes role only", async (_label, row) => {
    const fetchMock = mockFetch({ status: 200, body: { id: "u1" } }, [row]);
    pickFieldDevice();
    fireEvent.change(screen.getByLabelText("WhatsApp number"), { target: { value: "9876543210" } });
    expect(await screen.findByText(/permanently deletes everything this number has ever sent the bot/)).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Convert to field device" }));
    expect(await screen.findByText(/Converted field device Asha/)).toBeDefined();
    expect(bodyOf(fetchMock, "/api/proxy/users/u1")).toEqual({ role: "field_device" });
    expect(fetchMock.mock.calls.some(([u]) => u === "/api/proxy/users/staff-create")).toBe(false);
  });

  it("an existing field device: Field device type updates its notes only", async () => {
    const fetchMock = mockFetch({ status: 200, body: { id: "u1" } }, [DEVICE]);
    pickFieldDevice();
    fireEvent.change(screen.getByLabelText("WhatsApp number"), { target: { value: "9876543210" } });
    expect(await screen.findByText(/Existing field device: Field device 3210\. Submitting updates its notes/)).toBeDefined();
    fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "blue case" } });
    fireEvent.click(screen.getByRole("button", { name: "Update user" }));
    await screen.findByText(/Updated field device/);
    expect(bodyOf(fetchMock, "/api/proxy/users/u1")).toEqual({ new_staff_notes: "blue case" });
  });

  it("an existing field device under Staff type is promoted to staff and needs a geo entity", async () => {
    const fetchMock = mockFetch({ status: 200, body: { id: "u1" } }, [DEVICE]);
    render(<OnboardingConsole />);
    fireEvent.change(screen.getByLabelText("WhatsApp number"), { target: { value: "9876543210" } });
    expect(await screen.findByText(/Existing field device: Field device 3210\. Submitting converts it to a staff account/)).toBeDefined();
    const submit = screen.getByRole("button", { name: "Promote to staff" }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Geo entity search"), { target: { value: "Govt" } });
    fireEvent.click(await screen.findByText(/Govt Primary School · school · S001 · Block A/));
    fireEvent.click(submit);
    await screen.findByText(/Promoted\. Send this link to/);
    expect(bodyOf(fetchMock, "/api/proxy/users/u1")).toEqual({
      role: "education_official",
      new_geo_entity_id: "g1",
      new_role_title: "Teacher",
    });
  });

  it("still refuses dev/admin numbers", async () => {
    mockFetch({ status: 200, body: {} }, [{ ...EXISTING, role: "admin" }]);
    pickFieldDevice();
    fireEvent.change(screen.getByLabelText("WhatsApp number"), { target: { value: "9876543210" } });
    expect(await screen.findByText(/belongs to a admin account/)).toBeDefined();
    expect((screen.getByRole("button", { name: "Create user" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("Find tab — field devices", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });
  const DEVICE_ROW = {
    ...EXISTING,
    id: "d1",
    external_id: "919800000009",
    name: "Field device 0009",
    role: "field_device",
    role_title: null,
    staff_notes: "phone 3",
    geo_entity_id: null,
    geo_entity_name: null,
    geo_entity_type: null,
    geo_code: null,
    students: 0,
    share_link: null,
    link: "https://dashboard.padhaipal.com/d/d1",
  };

  it("lists a field device as such (no dashboard / share link / message) and edits its number and notes only", async () => {
    const patches: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith("/api/proxy/users/staff?")) {
          return jsonResponse(200, { total: 1, offset: 0, limit: 100, rows: [DEVICE_ROW] });
        }
        if (url === "/api/proxy/users/d1" && init?.method === "PATCH") {
          patches.push(JSON.parse(init.body as string));
          return jsonResponse(200, {});
        }
        if (url === "/api/proxy/users/d1") return jsonResponse(200, { ...DEVICE_ROW, geo_entity: null, ancestors: [] });
        return jsonResponse(404, { message: `unmocked ${url}` });
      }),
    );
    render(<OnboardingConsole />);
    fireEvent.click(screen.getByRole("tab", { name: "Find" }));
    const row = (await screen.findAllByTestId("staff-row"))[0];
    expect(within(row).getByTestId("staff-type").textContent).toBe("field device");
    expect(row.textContent).toContain("Field device 0009");
    expect(row.textContent).toContain("919800000009");
    expect(within(row).queryAllByRole("link")).toHaveLength(0);
    expect(within(row).queryByRole("button", { name: /Generate/ })).toBeNull();

    fireEvent.click(within(row).getByRole("button", { name: "Field device 0009" }));
    const notes = (await screen.findByLabelText("Notes")) as HTMLTextAreaElement;
    expect(notes.value).toBe("phone 3");
    expect(screen.queryByLabelText("Full name")).toBeNull();
    expect(screen.queryByLabelText("Geo entity search")).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByText("Link")).toBeNull();
    const save = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(notes, { target: { value: "phone 4" } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(patches).toEqual([{ new_staff_notes: "phone 4" }]));
  });
});
