import ExcelJS from "exceljs";
import Decimal from "decimal.js";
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

function addResults(book, results, kinds, maxima = {}) {
  for (const kind of kinds) {
    const sheet = book.addWorksheet(kind === "paper" ? "Papers" : "Posters");
    const columns = ["Rank", "Code", "Title", "Submitted", "Assigned", "Average", "Status"];
    if (kind === "paper") columns.push("Session code", "Session title", "Venue", "Date (PKT)", "Start (PKT)", "End (PKT)", "Authors", "Presenter", "Affiliation", "Contact phone", "Contact email");
    columns.push("Team","Members","Participation","Zoom","Presentation","Document");
    if(kind==="poster") columns.push("Presenter","Affiliation","Phone","Email");
    columns.push("Pending assignments", "Maximum marks", "Unassigned");
    sheet.addRow(columns).font = { bold: true };
    for (const row of results[kind]) {
      const values = [row.rank, row.code, row.title, row.count, row.assigned, row.complete ? row.average : null, row.complete ? "Complete" : "Pending"];
      if (kind === "paper") values.push(row.session?.code ?? "Unscheduled", row.session?.title ?? "", row.session?.venue ?? "", row.session?.date ?? "", row.session?.startTime ?? "", row.session?.endTime ?? "", row.authors ?? "", row.presenter_name ?? "", row.affiliation ?? "", row.contact_phone ?? "", row.contact_email ?? "");
      const x=row.extra||{};
      values.push(x.team||"",x.members?.join(", ")||"",x.mode||"In person",x.zoom||"",x.presentation||"",x.document||"");
      if(kind==="poster") values.push(x.presenter_name||"",x.affiliation||"",x.contact_phone||"",x.contact_email||"");
      values.push(Math.max(0,row.assigned-row.count),maxima[kind]??null,row.assigned===0?"Yes":"No");
      sheet.addRow(values);
    }
    sheet.getColumn(6).numFmt = "0.00";
    [10,22,60,15,15,15,15,...(kind === "paper" ? [20,35,28,15,15,15,45,30,40,24,36] : [])].forEach((width,i)=>{sheet.getColumn(i+1).width=width;});
    styleReport(sheet);
  }
}
export async function resultsWorkbook(results) {
  const book = new ExcelJS.Workbook();
  addResults(book, results, ["paper","poster"]);
  return Buffer.from(await book.xlsx.writeBuffer()).toString("base64");
}

// All exports are snapshots of the authenticated administrator's current data.
// A pending assignment is NOT a zero score; unassigned entries are separate.
const reportScopes = ["all", "paper", "poster", "sessions", "staff", "pending"];
const streamLabel = kind => kind === "paper" ? "Paper" : "Poster";
const roleLabel = role => role === "session_handler" ? "Session Handler" : "Poster Evaluator";
const percent = (done, total) => total ? done / total : null;
const totalMarks = score => score ? Decimal.sum(...score.marks).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber() : null;
const pkt = timestamp => timestamp ? new Date(new Date(timestamp).getTime() + 5 * 3600000).toISOString().slice(0,19).replace("T"," ") : "";
function styleReport(sheet) {
  sheet.views = [{state:"frozen",ySplit:1}];
  const header = sheet.getRow(1);
  header.font = {bold:true,color:{argb:"FFFFFFFF"}};
  header.fill = {type:"pattern",pattern:"solid",fgColor:{argb:"FF086653"}};
  header.alignment = {vertical:"middle",wrapText:true};
  header.height = 34;
  sheet.autoFilter = {from:{row:1,column:1},to:{row:Math.max(1,sheet.rowCount),column:header.cellCount}};
  header.eachCell((cell,i)=>{
    const column=sheet.getColumn(i);
    const name=String(cell.value);
    const long=/title|remarks|members|authors|affiliation|document|presentation|description|zoom|definition/i.test(name);
    column.width=Math.max(column.width||0,long?45:Math.min(32,Math.max(15,name.length+3)));
    if (/completion rate|score percentage/i.test(name)) column.numFmt="0.00%";
    else if (/average|marks|^score:|^individual total/i.test(name)) column.numFmt="0.00";
    else if (/code|phone|email|username|date|time/i.test(name)) column.numFmt="@";
  });
  sheet.eachRow((row,i)=>{
    if(i===1)return;
    row.alignment={vertical:"top",wrapText:true};
    if(i%2===0)row.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FFF1F7F4"}};
  });
}
function reportSheet(book,name,headers,rows) {
  const sheet=book.addWorksheet(name);
  sheet.addRow(headers);
  for(const row of rows) sheet.addRow(row);
  styleReport(sheet);
  return sheet;
}
export async function conferenceWorkbook(state, scope = "all") {
  if(!reportScopes.includes(scope)) throw new PortalError("Choose a valid Excel report.");
  const book=new ExcelJS.Workbook();
  book.creator="IMEC Portal";
  book.created=new Date();
  const kinds=["paper","poster"];
  const selected=scope==="paper"||scope==="poster"?[scope]:scope==="sessions"?["paper"]:kinds;
  const users=new Map(state.users.map(u=>[u.id,u]));
  const sessions=new Map(state.paperSessions.map(s=>[s.id,s]));
  const scores=new Map(state.scores.map(s=>[JSON.stringify([s.kind,s.item_id,s.user_id]),s]));
  const maxima=Object.fromEntries(kinds.map(k=>[k,Decimal.sum(...state.rubrics[k].map(c=>c.max)).toNumber()]));
  const records=Object.fromEntries(kinds.map(kind=>[kind,new Map(state[kind+"s"].map(item=>[item.id,item]))]));
  const assignments=[];
  const unassigned=[];
  const staff=state.users.filter(u=>u.role==="session_handler"||u.role==="poster_evaluator");
  const byUser=new Map(staff.map(u=>[u.id,{assigned:0,done:0,sessions:0}]));
  const bySession=new Map(state.paperSessions.map(s=>[s.id,{papers:[],assigned:0,done:0}]));
  bySession.set(null,{papers:[],assigned:0,done:0});
  for(const session of state.paperSessions) for(const id of session.handlers) {
    const stats=byUser.get(id); if(stats) stats.sessions++;
  }
  for(const kind of kinds) for(const result of state.results[kind]) {
    const item=records[kind].get(result.id);
    const ids=kind==="paper"?item.chairs:item.evaluators;
    const session=kind==="paper"?sessions.get(item.sessionId):null;
    const sessionStats=kind==="paper"?bySession.get(session?.id??null):null;
    if(sessionStats)sessionStats.papers.push(result);
    if(!ids.length)unassigned.push({kind,item,session});
    for(const id of ids) {
      const score=scores.get(JSON.stringify([kind,item.id,id]));
      const user=users.get(id);
      const assignment={kind,item,session,user,score};
      assignments.push(assignment);
      const stats=byUser.get(id);
      if(stats){stats.assigned++;if(score)stats.done++;}
      if(sessionStats){sessionStats.assigned++;if(score)sessionStats.done++;}
    }
  }
  const statusSummary=selected.map(kind=>{
    const rows=state.results[kind];
    const assigned=rows.reduce((n,r)=>n+r.assigned,0), done=rows.reduce((n,r)=>n+r.count,0);
    return [streamLabel(kind),rows.length,rows.filter(r=>r.complete).length,rows.filter(r=>!r.complete&&r.assigned>0).length,rows.filter(r=>!r.assigned).length,assigned,done,assigned-done,percent(done,assigned),maxima[kind]];
  });
  reportSheet(book,"Summary",["Stream","Submissions","Completed submissions","Pending submissions (assigned)","Unassigned submissions","Evaluation assignments","Evaluations submitted","Evaluations pending","Completion rate","Maximum marks"],statusSummary);
  reportSheet(book,"Report guide",["Field","Definition"],[
    ["Generated (PKT)",pkt(book.created.toISOString())],
    ["Scope",scope==="all"?"All streams and staff":scope],
    ["Completion rate","Completed evaluation assignments divided by all evaluation assignments. Blank if no assignments."],
    ["Pending","Assigned evaluation not submitted; individual score and final average remain blank."],
    ["Unassigned","Submission has no assigned staff. It is not counted as a pending staff assignment."],
    ["Final rank and average","All assigned evaluators must submit marks. Existing rounded average and shared ranks are preserved."],
    ["Sessions","In-person and online scheduling details; unscheduled papers shown separately."],
    ["Confidentiality","Administrator report. Contains participant contacts, evaluation remarks and marks. No passwords, password hashes or CNIC."],
  ]);
  if(["all","paper","poster"].includes(scope))addResults(book,state.results,selected,maxima);
  if(["all","paper","sessions"].includes(scope)) {
    const rows=[];
    for(const [id,stats] of bySession) {
      if(id===null&&!stats.papers.length)continue;
      const s=sessions.get(id);
      rows.push([s?.code??"Unscheduled",s?.title??"",s?.date??"",s?.startTime??"",s?.endTime??"",s?.venue??"",
        s?.handlers.map(h=>users.get(h)?.name??"Unknown staff").join("; ")??"",
        s?.handlers.length??0,stats.papers.length,stats.papers.filter(r=>r.complete).length,
        stats.papers.filter(r=>r.assigned&&!r.complete).length,stats.papers.filter(r=>!r.assigned).length,
        stats.assigned,stats.done,stats.assigned-stats.done,percent(stats.done,stats.assigned)]);
    }
    reportSheet(book,"Sessions",["Session code","Session title","Date (PKT)","Start (PKT)","End (PKT)","Venue","Session handlers","Handlers assigned","Papers","Papers completed","Papers pending (assigned)","Papers unassigned","Evaluation assignments","Evaluations submitted","Evaluations pending","Completion rate"],rows);
  }
  if(scope!=="pending"){
    const rows=staff.filter(u=>selected.includes(u.role==="session_handler"?"paper":"poster")).map(u=>{
      const s=byUser.get(u.id);
      return [u.name,u.username,roleLabel(u.role),u.role==="session_handler"?s.sessions:null,s.assigned,s.done,s.assigned-s.done,percent(s.done,s.assigned),!s.assigned?"No assignments":s.done===s.assigned?"Complete":"Pending"];
    });
    reportSheet(book,"Staff workload",["Staff name","Username","Role","Sessions assigned","Assigned submissions","Evaluated submissions","Pending submissions","Completion rate","Status"],rows);
    for(const kind of selected) {
      const rubric=state.rubrics[kind];
      const headers=["Submission code","Title","Session code","Staff name","Username","Role","Status","Individual total","Maximum marks","Score percentage","Submitted at (PKT)","Remarks"];
      if(kind==="poster")headers.push(...rubric.map(c=>"Score: "+c.name+" / "+c.max));
      const rows=assignments.filter(a=>a.kind===kind).map(({item,session,user,score})=>{
        const total=totalMarks(score);
        return [item.code,item.title,kind==="paper"?session?.code??"Unscheduled":"",user?.name??"Unknown staff",user?.username??"",roleLabel(kind==="paper"?"session_handler":"poster_evaluator"),score?"Submitted":"Pending",total,maxima[kind],score?percent(total,maxima[kind]):null,pkt(score?.submitted_at),score?.remarks??"",...(kind==="poster"?rubric.map((_,i)=>score?.marks[i]??null):[])];
      });
      reportSheet(book,streamLabel(kind)+" evaluations",headers,rows);
    }
  }
  const pendingRows=assignments.filter(a=>selected.includes(a.kind)&&!a.score).map(({kind,item,session,user})=>
    [streamLabel(kind),item.code,item.title,kind==="paper"?session?.code??"Unscheduled":"",user?.name??"Unknown staff",user?.username??"","Awaiting evaluation"]);
  pendingRows.push(...unassigned.filter(a=>selected.includes(a.kind)).map(({kind,item,session})=>
    [streamLabel(kind),item.code,item.title,kind==="paper"?session?.code??"Unscheduled":"","","","Needs staff assignment"]));
  reportSheet(book,"Pending work",["Stream","Submission code","Title","Session code","Staff name","Username","Action required"],pendingRows);
  if(["all","paper","poster"].includes(scope))
    reportSheet(book,"Rubrics",["Stream","Criterion","Maximum marks","Scoring method"],selected.flatMap(kind=>state.rubrics[kind].map(c=>[streamLabel(kind),c.name,c.max,kind==="paper"?"Total marks entered":"Criterion performance levels"])));
  return Buffer.from(await book.xlsx.writeBuffer()).toString("base64");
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
