const https=require('https'),fs=require('fs'),path=require('path'),crypto=require('crypto');
// Fake SponsorBlock: one known video with a sponsor (4–9 s) and a subscribe reminder (20–23 s).
const SB_ID='dQw4w9WgXcQ'; const window_hits=[];
const opts={key:fs.readFileSync(__dirname+'/key.pem'),cert:fs.readFileSync(__dirname+'/cert.pem')};
https.createServer(opts,(req,res)=>{
  const host=(req.headers.host||'').split(':')[0]; const url=new URL(req.url,'https://x');
  if(url.pathname.startsWith('/media/')){
    const f=path.join(__dirname,url.pathname); if(!fs.existsSync(f)){res.writeHead(404);return res.end();}
    const stat=fs.statSync(f); const range=req.headers.range;
    if(range){const [s,e]=range.replace('bytes=','').split('-');const start=+s,end=e?+e:stat.size-1;
      res.writeHead(206,{'Content-Type':'video/webm','Content-Range':`bytes ${start}-${end}/${stat.size}`,'Accept-Ranges':'bytes','Content-Length':end-start+1});
      return fs.createReadStream(f,{start,end}).pipe(res);}
    res.writeHead(200,{'Content-Type':'video/webm','Content-Length':stat.size,'Accept-Ranges':'bytes'});return fs.createReadStream(f).pipe(res);
  }
  if(host.includes('sponsor.ajay.app')&&url.pathname.startsWith('/api/skipSegments/')){
    window_hits.push(req.url); const prefix=url.pathname.split('/').pop();
    const hash=crypto.createHash('sha256').update(SB_ID).digest('hex');
    if(!hash.startsWith(prefix)){res.writeHead(404);return res.end('Not Found');}
    res.writeHead(200,{'Content-Type':'application/json'});
    return res.end(JSON.stringify([{videoID:SB_ID,hash,segments:[
      {segment:[4,9],category:'sponsor',UUID:'u1',videoDuration:40,actionType:'skip'},
      {segment:[20,23],category:'interaction',UUID:'u2',videoDuration:40,actionType:'skip'}]},
      {videoID:'someOtherVid',hash:prefix+'x',segments:[{segment:[1,2],category:'sponsor',UUID:'zz'}]}]));
  }
  if(url.pathname==='/__sbhits'){res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify(window_hits));}
  const page=host.includes('youtube')?'yt.html':host.includes('netflix')?'nf.html':host.includes('hotstar')?'hs.html':null;
  if(!page){res.writeHead(404);return res.end('no');}
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(fs.readFileSync(path.join(__dirname,page)));
}).listen(8443,()=>console.log('listening'));
