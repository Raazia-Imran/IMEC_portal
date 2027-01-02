import test from "node:test";
import assert from "node:assert/strict";
import { handle } from "../api/portal.js";
process.env.DEV_MEMORY = "true";
process.env.SETUP_TOKEN = "only-used-in-unit-test";
const origin = "http://localhost:4180";
async function send(body, auth = {}, status = 200) {
  const response = await handle(
    new Request(origin + "/api/portal", {
      method: body ? "POST" : "GET",
      headers: {
        origin,
        "Content-Type": "application/json",
        cookie: auth.cookie || "",
        "X-CSRF-Token": auth.csrf || "",
      },
      body: body ? JSON.stringify(body) : undefined,
    }),
  );
  const result = await response.json();
  assert.equal(response.status, status, result.error);
  return {
    ...result,
    cookie: response.headers.get("set-cookie")?.split(";")[0],
  };
}
const password = "unit-test-fixture";
async function login(username) {
  const { cookie } = await send({ action: "login", username, password });
  return { ...(await send(null, { cookie })), cookie };
}
test("admin reauthentication, password policy, session revocation and staff isolation",async()=>{
  await send({action:"setup",username:"admin",password,setupToken:process.env.SETUP_TOKEN});
  const a=await login("admin"), b=await login("admin");
  await send({action:"create_user",username:"judge",name:"Judge",role:"session_handler",password},a);
  await send({action:"activate_staff_accounts"},a);
  const judge=await login("judge");
  const next="changed-test-password";
  const change={action:"change_admin_password",password,newPassword:next,confirmPassword:next};
  await send(change,judge,403);
  await send({action:"excel_results"},judge,403);
  await send({action:"excel_results",scope:"staff"},judge,403);
  await send({action:"excel_results",scope:"invalid"},a,400);
  await send({action:"save_reviewer_score"},a,400);
  await send({action:"policy"},a,400);
  await send({...change,password:"wrong-password"},a,403);
  await send({...change,confirmPassword:"mismatch"},a,400);
  for(const value of [password,"short"]) await send({...change,newPassword:value,confirmPassword:value},a,400);
  assert.ok((await send({action:"excel_results"},b)).workbook);
  await send(change,a);
  for(const session of [a,b]) assert.equal((await send(null,session)).user,null);
  assert.equal((await send(null,judge)).user.username,"judge");
  await send({action:"login",username:"admin",password},{},401);
  await send({action:"login",username:"admin",password:next});
});
