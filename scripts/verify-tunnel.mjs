export async function verifyTunnel(url,request=fetch) {
  if(!/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/i.test(url)) return false;
  try {
    const response=await request(url+'/api/status',{redirect:'error',signal:AbortSignal.timeout(5000),cache:'no-store'});
    if(response.status!==401) {
      await response.body?.cancel();
      return false;
    }
    return (await response.json()).needAuth===true;
  } catch { return false; }
}
