// Reads the uploaded children sheet (rows of cells) into what pp-sketch's
// POST device-children/:id/import takes. Names, ages and numbers are judged
// there, so that WhatsApp and Excel follow one set of rules; this file only
// finds the columns and turns cells into plain values.

export type SheetChild = { name: string; age?: number; home_phone?: string };
export type ParsedSheet = { children: SheetChild[] } | { error: string };

export const MAX_CHILDREN = 300;

const COLUMNS: Record<keyof SheetChild, string[]> = {
  name: ["name", "child name", "student name", "child", "student", "नाम"],
  age: ["age", "उम्र", "आयु"],
  home_phone: [
    "home whatsapp number",
    "home number",
    "home phone",
    "whatsapp number",
    "phone number",
    "mobile number",
    "phone",
    "mobile",
    "number",
    "मोबाइल",
    "फोन",
  ],
};

const cellText = (cell: unknown): string => (cell === null || cell === undefined ? "" : String(cell).trim());

export function parseChildrenSheet(rows: readonly (readonly unknown[])[]): ParsedSheet {
  // The headings may sit below a title row.
  for (let h = 0; h < Math.min(rows.length, 10); h++) {
    const heads = rows[h].map((c) => cellText(c).toLowerCase().replace(/\s+/g, " "));
    const find = (key: keyof SheetChild) => heads.findIndex((head) => COLUMNS[key].includes(head));
    const at = { name: find("name"), age: find("age"), home_phone: find("home_phone") };
    if (at.name < 0 || at.age < 0) continue;

    const children: SheetChild[] = [];
    for (const row of rows.slice(h + 1)) {
      const name = cellText(row[at.name]);
      const ageText = cellText(row[at.age]);
      const phone = at.home_phone < 0 ? "" : cellText(row[at.home_phone]);
      if (!name && !ageText && !phone) continue;
      const child: SheetChild = { name };
      // "6 years" → 6; something unreadable goes up as 0 and is refused
      // there with the row's name against it.
      if (ageText) child.age = Math.floor(Number(/\d+(\.\d+)?/.exec(ageText)?.[0] ?? 0));
      if (phone) child.home_phone = phone;
      children.push(child);
    }
    if (children.length === 0) return { error: "There are no children under the headings." };
    if (children.length > MAX_CHILDREN) {
      return { error: `That is ${children.length} children. Upload at most ${MAX_CHILDREN} in one file.` };
    }
    return { children };
  }
  return { error: 'Could not find the headings "Name" and "Age". Use the template, or add those headings.' };
}
