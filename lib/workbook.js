import ExcelJS from "exceljs";
import JSZip from "jszip";
import yauzl from "yauzl";
import { on } from "node:events";
import { promisify } from "node:util";
import {
  PortalError,
  templates,
  importHeaders,
} from "./domain.js";

const maxBytes = 1024 * 1024;
const maxExpandedBytes = 8 * maxBytes;
const maxRows = 2000;
const numericHeaders = new Set([
  "maximum",
]);
const openZip = promisify(yauzl.fromBuffer);

function headersFor(type) {
  if (!Object.hasOwn(templates, type))
    throw new PortalError("Invalid import type.");
  return templates[type];
}

export async function excelTemplate(type) {
  const headers = headersFor(type);
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(type, {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  sheet.columns = headers.map((header) => ({
    header,
    width: ["name", "title", "criterion"].includes(header) ? 44 : 26,
    style: { numFmt: numericHeaders.has(header) ? "General" : "@" },
  }));
  sheet.getRow(1).font = { bold: true };
  return Buffer.from(await workbook.xlsx.writeBuffer()).toString("base64");
}

// Rebuild the archive from size-checked streams so the workbook parser only
// sees the validated entries, even if the original ZIP has conflicting metadata.
async function checkedArchive(buffer) {
  const input = await openZip(buffer, {
    lazyEntries: true,
    strictFileNames: true,
  });
  const output = new JSZip();
  const names = new Set();
  let expanded = 0;
  try {
    if (input.entryCount > 128) throw new Error("Too many workbook parts");
    const entries = on(input, "entry", { close: ["end"] });
    const openStream = promisify(input.openReadStream.bind(input));
    input.readEntry();
    for await (const [entry] of entries) {
      const name = entry.fileName;
      expanded += entry.uncompressedSize;
      if (
        expanded > maxExpandedBytes ||
        names.has(name) ||
        entry.isEncrypted() ||
        /(^|\/)(vbaProject\.bin|embeddings|externalLinks)(\/|$)/i.test(name)
      ) {
        throw new Error("Unsupported workbook archive");
      }
      names.add(name);
      if (!name.endsWith("/")) {
        const chunks = [];
        for await (const chunk of await openStream(entry)) chunks.push(chunk);
        output.file(name, Buffer.concat(chunks), { createFolders: false });
      }
      input.readEntry();
    }
    if (!names.has("[Content_Types].xml") || !names.has("xl/workbook.xml")) {
      throw new Error("Missing workbook parts");
    }
    return await output.generateAsync({ type: "nodebuffer" });
  } finally {
    input.close();
  }
}

function cellValue(cell, header) {
  const { type, value } = cell;
  if (type === ExcelJS.ValueType.Null) return "";
  if (type === ExcelJS.ValueType.String || type === ExcelJS.ValueType.RichText)
    return cell.text;
  if (
    numericHeaders.has(header) &&
    type === ExcelJS.ValueType.Number &&
    Number.isFinite(value)
  ) {
    return String(value);
  }
  return null;
}

export async function excelRows(type, encoded) {
  const headers = headersFor(type);
  if (
    typeof encoded !== "string" ||
    !encoded.length ||
    encoded.length > 4 * Math.ceil(maxBytes / 3)
  ) {
    throw new PortalError("Choose an Excel workbook of 1 MB or less.");
  }
  const buffer = Buffer.from(encoded, "base64");
  if (buffer.length > maxBytes || buffer.toString("base64") !== encoded) {
    throw new PortalError("Invalid Excel upload.");
  }

  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(await checkedArchive(buffer));
  } catch {
    throw new PortalError(
      "Could not read this workbook. Use a valid, unprotected .xlsx template without macros or external links.",
    );
  }
  const [sheet] = workbook.worksheets;
  if (
    workbook.worksheets.length !== 1 ||
    sheet.name !== type ||
    sheet.state !== "visible"
  ) {
    throw new PortalError(
      "Use the selected import template and keep its original worksheet name.",
    );
  }

  const first = sheet.getRow(1);
  const actual = importHeaders(
    type,
    headers.slice(0, first.actualCellCount).map((_, i) =>
      cellValue(first.getCell(i + 1))
        ?.trim()
        .toLowerCase(),
    ),
  );
  if (!actual || first.actualCellCount !== actual.length) {
    throw new PortalError("Expected Excel header: " + headers.join(", "));
  }
  const rows = [];
  sheet.eachRow((row, number) => {
    if (number === 1) return;
    const values = actual.map((header, i) =>
      cellValue(row.getCell(i + 1), header),
    );
    let extra = false;
    row.eachCell((cell, column) => {
      if (column > actual.length && cellValue(cell)?.trim() !== "")
        extra = true;
    });
    if (!extra && values.every((value) => value !== null && !value.trim()))
      return;
    let error;
    if (extra) error = "Incorrect number of columns.";
    else if (values.includes(null))
      error =
        "Use plain text in text columns and numbers in score or maximum columns. Formulas and other cell types are unsupported.";
    rows.push({
      number,
      values: actual.length === headers.length ? values : [...values, ...Array(headers.length - actual.length).fill("")],
      error,
    });
    if (rows.length > maxRows)
      throw new PortalError("Maximum 2,000 data rows.");
  });
  return rows;
}

export async function resultsWorkbook(results) {
  const book = new ExcelJS.Workbook();
  for (const kind of ["paper", "poster"]) {
    const sheet = book.addWorksheet(kind === "paper" ? "Papers" : "Posters");
    const columns = ["Rank", "Code", "Title", "Submitted", "Assigned", "Average", "Status"];
    if (kind === "paper") columns.push("Session code", "Session title", "Venue", "Date (PKT)", "Start (PKT)", "End (PKT)", "Authors", "Presenter", "Affiliation", "Contact phone", "Contact email");
    columns.push("Team","Members","Participation","Zoom","Presentation","Document");
    if(kind==="poster") columns.push("Presenter","Affiliation","Phone","Email");
    sheet.addRow(columns).font = { bold: true };
    for (const row of results[kind]) {
      const values = [row.rank, row.code, row.title, row.count, row.assigned, row.complete ? row.average : null, row.complete ? "Complete" : "Pending"];
      if (kind === "paper") values.push(row.session?.code ?? "Unscheduled", row.session?.title ?? "", row.session?.venue ?? "", row.session?.date ?? "", row.session?.startTime ?? "", row.session?.endTime ?? "", row.authors ?? "", row.presenter_name ?? "", row.affiliation ?? "", row.contact_phone ?? "", row.contact_email ?? "");
      const x=row.extra||{};
      values.push(x.team||"",x.members?.join(", ")||"",x.mode||"In person",x.zoom||"",x.presentation||"",x.document||"");
      if(kind==="poster") values.push(x.presenter_name||"",x.affiliation||"",x.contact_phone||"",x.contact_email||"");
      sheet.addRow(values);
    }
    sheet.getColumn(6).numFmt = "0.00";
    [10,22,60,15,15,15,15,...(kind === "paper" ? [20,35,28,15,15,15,45,30,40,24,36] : [])].forEach((width,i)=>{sheet.getColumn(i+1).width=width;});
    sheet.views = [{state:"frozen",ySplit:1}];
  }
  return (await book.xlsx.writeBuffer()).toString("base64");
}

// Returned only to the authenticated administrator after a successful account import.
export async function credentialsWorkbook(rows) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Generated passwords");
  sheet.addRow(["Name", "Username", "Role", "Password"]).font = {bold:true};
  for (const row of rows) sheet.addRow(row);
  [35,28,25,45].forEach((width,i) => {sheet.getColumn(i+1).width = width;});
  return Buffer.from(await book.xlsx.writeBuffer()).toString("base64");
}
