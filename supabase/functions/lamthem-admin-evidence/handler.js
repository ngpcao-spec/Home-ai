const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const messagePattern = /^[1-9][0-9]{0,18}$/;
const incidentKinds = new Set(['work','interruption','payment']);
const maxRequestBytes = 512;

async function readFields(request) {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) return JSON.parse(text + decoder.decode());
      size += value.byteLength;
      if (size>maxRequestBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      text += decoder.decode(value,{stream:true});
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export function createEvidenceHandler({url,anonKey,serviceKey,allowedOrigin,fetcher=fetch}) {
  const project = url?.replace(/\/$/,'');
  return async request => {
    const headers = new Headers({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin'});
    const reject = status => new Response(null,{status,headers});
    const origin = request.headers.get('origin');
    if (origin && origin!==allowedOrigin) return reject(403);
    if (origin) {
      headers.set('Access-Control-Allow-Origin',origin);
      headers.set('Access-Control-Allow-Headers','authorization, apikey, content-type, x-client-info');
      headers.set('Access-Control-Allow-Methods','POST, OPTIONS');
    }
    if (request.method==='OPTIONS') return reject(204);
    if (request.method!=='POST') return reject(405);
    if (!project || !anonKey || !serviceKey) return reject(503);

    const authorization = request.headers.get('authorization');
    if (!authorization?.startsWith('Bearer ')) return reject(401);
    const fields = await readFields(request);
    if (!fields || typeof fields.invitation!=='string' || !idPattern.test(fields.invitation)
      || typeof fields.message!=='string' || !messagePattern.test(fields.message) || !incidentKinds.has(fields.kind)) return reject(400);
    const call = (path,options) => fetcher(project+path,{...options,redirect:'error',signal:AbortSignal.timeout(6000)});
    try {
      const access = await call('/rest/v1/rpc/lamthem_admin_chat_asset',{
        method:'POST',
        headers:{Authorization:authorization,apikey:anonKey,'Content-Type':'application/json'},
        body:JSON.stringify({p_invitation:fields.invitation,p_kind:fields.kind,p_message:fields.message}),
      });
      if (!access.ok) return reject([401,403].includes(access.status) ? access.status : 404);
      const path = await access.json();
      if (typeof path!=='string' || !path.startsWith(fields.invitation+'/') ||
        !/^[a-f0-9]{64}\.jpg$/.test(path.slice(fields.invitation.length+1))) return reject(404);
      const object = await call('/storage/v1/object/authenticated/lamthem-chat-photos/'+path,{
        headers:{Authorization:'Bearer '+serviceKey,apikey:serviceKey},
      });
      if (!object.ok || object.headers.get('content-type')?.split(';')[0]!=='image/jpeg') return reject(404);
      headers.set('Content-Type','application/octet-stream');
      return new Response(object.body,{status:200,headers});
    } catch {
      return reject(503);
    }
  };
}
