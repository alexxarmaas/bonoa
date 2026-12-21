import { chromium } from "playwright";
import assert from "node:assert/strict";
const base = "http://127.0.0.1:3035";
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined});
const page = await browser.newPage({viewport:{width:360,height:800}});
page.setDefaultTimeout(5000);
const user = {id:crypto.randomUUID(),email:"sample@qa.invalid"};
const shop = crypto.randomUUID();
const link = crypto.randomUUID();
let status = "unlinked";
let confirmed = false;
try {
  await page.addInitScript(({user, key}) => {
    localStorage.setItem(key,JSON.stringify({user,access_token:"test",refresh_token:"test",expires_at:Math.floor(Date.now()/1000)+3600}));
    sessionStorage.setItem("bonoa.link.tramassso",user.id+":"+(Date.now()+60000));
  }, {user,key:"sb-"+new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname.split(".")[0]+"-auth-token"});
  await page.route("**/*",route=>{
    const url = new URL(route.request().url());
    if(url.origin === base) return route.continue();
    if(url.origin !== new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin) return route.abort();
    const name=url.pathname.split("/").pop();
    const body = JSON.parse(route.request().postData() || "{}");
    const reply = json => route.fulfill({json});
    if(name==="user") return reply(user);
    if(name==="profiles") return reply([{display_name:"QA"}]);
    if(name==="businesses") { const b={id:shop,name:"QA",slug:"qa",onboarding_completed_at:new Date().toISOString(),status:"active"}; return reply(route.request().headers().accept?.includes("object")?b:[b]); }
    if(name==="business_members") return reply([{role:"owner"}]);
    if(name==="link-tramassso") return reply({username:"qa",nonce:link});
    if(name==="my_tramassso_link"){
      if(body.action==="confirm" && body.nonce===link) confirmed=true;
      return reply(confirmed?"qa":null);
    }
    if(name==="tramassso_discount"){
      if(body.expected_link===link) status=body.decision?"approved":"pending";
      return reply({status,link:status==="unlinked"?null:link});
    }
    return reply([]);
  });
  page.on("dialog", d=>d.accept());
  await page.goto(base+"/profile#tramassso="+"A".repeat(43));
  await page.getByText("Confirmar vinculación").click();
  await page.getByText("Cuenta vinculada · @qa").waitFor();
  assert(confirmed);
  await page.goto(base+"/business/"+shop+"/scan");
  await page.getByPlaceholder("bonoa:v1:...").fill("bonoa:v1:"+crypto.randomUUID());
  await page.getByText("Usar código").click();
  await page.getByText(/No autorizado/).waitFor();
  assert.equal(await page.getByText("Autorizar descuento").count(),0);
  status="pending";
  await page.getByText("Volver a comprobar").click();
  await page.getByText("Autorizar descuento").click();
  await page.getByText(/Autorizado en esta tienda/).waitFor();
  await page.getByText("Retirar permiso").click();
  await page.getByText(/Sin descuento hasta/).waitFor();
  console.log("PASS linked profile, scan, approval and withdrawal (mocked API)");
} catch(error) {
  console.error((await page.locator("body").innerText()).slice(0,600));
  throw error;
} finally { await browser.close(); }
