// Donations go through Global Development Group (GDG), which runs J1286N
// Lifteracy as an approved project and issues the tax receipts. We only link
// to GDG's donate page: no payment, donor data or cookies on our side.
//
// GDG's page reads three parameters: projectNum preselects the project (and
// loads its Raisely card form, profile j1286n-lifteracy), projectName fills
// the bank-transfer reference ("J1286N - Lifteracy"), and region picks the
// country's content. The US is a separate site: GDG's main site ignores
// region=USA, so it links to globaldevelopmentusa.org directly.

// Off until GDG approves the page's wording. The Donate buttons, and the
// header changes that make room for them, only render when this is true.
export const SHOW_DONATE = false;

export type GdgRegion = "AUS" | "NZ" | "UK" | "USA";

const PROJECT_QUERY = "projectNum=J1286N&projectName=Lifteracy";

export function gdgDonateUrl(region: GdgRegion): string {
  return region === "USA"
    ? `https://globaldevelopmentusa.org/Donate?${PROJECT_QUERY}`
    : `https://globaldevelopmentgroup.org/Donate?${PROJECT_QUERY}&region=${region}`;
}

// What a donor in each country gets, as GDG describes it.
export const GDG_REGIONS: { region: GdgRegion; country: string; tax: string }[] = [
  { region: "AUS", country: "Australia", tax: "Donations are tax deductible." },
  { region: "NZ", country: "New Zealand", tax: "Donations over $5 are eligible for a tax credit." },
  { region: "UK", country: "United Kingdom", tax: "Global Development Group is a registered Scottish charity." },
  {
    region: "USA",
    country: "United States",
    tax: "GDG USA is a nonprofit 501(c)(3) organization, where donations are tax-deductible to the fullest extent of the law.",
  },
];

// GDG's required statement (J1286N Project Description, section 6.4), word
// for word, wherever we fundraise or mention tax deductibility.
export const GDG_STATEMENT =
  "J1286N Lifteracy is an approved aid and development project of Global Development Group (ABN 57 102 400 993), an Australian DFAT-approved NGO that carries out quality humanitarian projects and provides long-term solutions to poverty. Australian donations for eligible development activities are tax-deductible. For more information, visit";
export const GDG_STATEMENT_URL = "http://www.globaldevelopment.org.au";

const US_TIME_ZONE =
  /^(America\/(New_York|Detroit|Chicago|Denver|Boise|Phoenix|Los_Angeles|Anchorage|Juneau|Sitka|Metlakatla|Yakutat|Nome|Adak|Menominee|Puerto_Rico|Indiana\/.+|Kentucky\/.+|North_Dakota\/.+)|Pacific\/(Honolulu|Guam|Saipan)|US\/.+)$/;

// A first guess at the donor's tax country from the browser's IANA time
// zone. Only preselects the picker: travellers' time zones are wrong, so the
// donor always confirms. null (India, Canada, ...) preselects nothing.
export function guessRegion(timeZone: string): GdgRegion | null {
  if (timeZone.startsWith("Australia/")) return "AUS";
  if (timeZone === "Pacific/Auckland" || timeZone === "Pacific/Chatham" || timeZone === "NZ") return "NZ";
  if (timeZone === "Europe/London" || timeZone === "Europe/Belfast" || timeZone === "GB") return "UK";
  if (US_TIME_ZONE.test(timeZone)) return "USA";
  return null;
}
