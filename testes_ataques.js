const solc=require('solc'),fs=require('fs'),ganache=require('ganache'),{ethers}=require('ethers');
function compile(dir,extra={}){const src={};for(const f of fs.readdirSync(dir))src[f]={content:fs.readFileSync(dir+'/'+f,'utf8')};for(const k in extra)src[k]={content:extra[k]};
 const o=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources:src,settings:{outputSelection:{'*':{'*':['abi','evm.bytecode.object']}}}})));
 const err=(o.errors||[]).filter(e=>e.severity==='error');if(err.length)throw new Error(dir+' '+err.map(e=>e.formattedMessage).join('\n'));
 return {c:o.contracts,w:(o.errors||[]).length}}
const FAKE=`pragma solidity >=0.4.25 <0.6.0; contract Fake{ function isOwner(address) public returns(bool){return true;} function transfer(address) public{} }`;
const dirs=['original','final',...fs.readdirSync('por_bug').sort().map(d=>'por_bug/'+d)];
const COL=1000,FEE=10;
async function env(dir,fee=FEE){const {c}=compile(dir,{'Fake.sol':FAKE});
 const p=new ethers.providers.Web3Provider(ganache.provider({logging:{quiet:true},chain:{hardfork:'istanbul'}}));p.pollingInterval=5;
 const s=[0,1,2,3].map(i=>p.getSigner(i));const A=await Promise.all(s.map(x=>x.getAddress()));
 const dep=async(f,n,sg,...a)=>{const k=c[f][n];const x=await new ethers.ContractFactory(k.abi,k.evm.bytecode.object,sg).deploy(...a,{gasLimit:5e6});await x.deployed();return x};
 const au=await dep('TokenAuction.sol','TokenAuction',s[0],COL,fee);
 const o={p,s,A,au,dep,
  tx:async(i,fn,args,value=0,x=au)=>{const t=await x.connect(s[i])[fn](...args,{gasLimit:2e6,value});await t.wait()},
  ok:async(...a)=>{try{await o.tx(...a);return true}catch(e){return false}},
  mine:async n=>{for(let i=0;i<n;i++)await p.send('evm_mine',[])},
  token:async(i,f='VerySimpleToken.sol',n='VerySimpleToken')=>{const t=await dep(f,n,s[i],...(n==='Fake'?[]:['t']));if(au.approveToken&&n!=='Fake')await o.tx(0,'approveToken',[t.address]);return t},
  owns:async(t,who)=>t.callStatic.isOwner(who),
  live:async(name,dur=20,seller=1)=>{const t=await o.token(seller);await o.tx(seller,'createAuction',[name,dur,t.address]);await o.tx(seller,'transfer',[au.address],0,t);await o.tx(seller,'initAuction',[name]);return t},
  join:async(i,name,v)=>{await o.tx(i,'sendCollateral',[name],COL);await o.tx(i,'bid',[name,v])}};
 return o}
// cada ataque devolve true se o bug se manifesta
const attacks={
 B01:async e=>{await e.live('x');const t=await e.token(2);return e.ok(2,'createAuction',['x',20,t.address])},
 B02:async e=>{await e.live('x');await e.join(2,'x',3000);await e.mine(25);return e.ok(3,'claimToken',['x'],2000)},
 B03:async e=>{await e.live('x');await e.join(2,'x',3000);await e.ok(3,'getFee',[]);return (await e.p.getBalance(e.au.address)).isZero()},
 B04:async e=>{await e.live('x');await e.tx(2,'sendCollateral',['x'],COL);return e.ok(2,'bid',['x',500])},
 B05:async e=>{await e.live('x');await e.tx(2,'sendCollateral',['x'],COL);return e.ok(2,'bid',['x',5])},
 B06:async e=>{const t=await e.token(1);await e.tx(1,'createAuction',['x',50,t.address]);await e.tx(1,'transfer',[e.au.address],0,t);await e.tx(1,'initAuction',['x']);return e.ok(3,'getProfit',['x'])},
 B07:async e=>{await e.live('x');await e.tx(2,'sendCollateral',['x'],COL);return e.ok(2,'sendCollateral',['x'],COL)},
 B08:async e=>{await e.live('x',3);await e.mine(8);return e.ok(2,'sendCollateral',['x'],COL)},
 B09:async e=>{const t=await e.live('x',3);await e.mine(8);if(e.au.reclaimToken)await e.ok(1,'reclaimToken',['x']);return !(await e.owns(t,e.A[1]))},
 B10:async e=>{const t=await e.live('x',8);await e.join(2,'x',3000);await e.mine(120);if(e.au.defaultAuction)await e.ok(1,'defaultAuction',['x']);return !(await e.owns(t,e.A[1]))},
 B11:async e=>{const t=await e.token(1);await e.tx(1,'createAuction',['x',3,t.address]);await e.mine(8);await e.tx(1,'transfer',[e.au.address],0,t);await e.tx(1,'initAuction',['x']);await e.tx(2,'sendCollateral',['x'],COL).catch(()=>{});return !(await e.ok(2,'bid',['x',3000]))},
 B12:async e=>{const t=await e.token(1);await e.tx(1,'createAuction',['eve',50,t.address]);await e.tx(1,'transfer',[e.A[2]],0,t);await e.tx(2,'createAuction',['bob',50,t.address]);await e.tx(2,'transfer',[e.au.address],0,t);return e.ok(1,'initAuction',['eve'])},
 B13:async e=>{const t=await e.token(1);await e.tx(1,'createAuction',['x',50,t.address]);await e.tx(1,'transfer',[e.au.address],0,t);if(e.au.cancelAuction)await e.ok(1,'cancelAuction',['x']);return !(await e.owns(t,e.A[1]))},
 B14:async e=>{const t=await e.token(1,'Fake.sol','Fake');return e.ok(1,'createAuction',['x',20,t.address])},
 B16:async e=>{await e.live('x');await e.tx(1,'sendCollateral',['x'],COL);return e.ok(1,'bid',['x',3000])},
};
async function happy(dir){const e=await env(dir);const t=await e.live('x');await e.join(2,'x',3000);await e.join(3,'x',2000);await e.mine(25);
 await e.tx(2,'claimToken',['x'],2000);await e.tx(3,'claimCollateral',['x']);await e.tx(1,'getProfit',['x']);await e.tx(0,'getFee',[]);
 if(!(await e.owns(t,e.A[2])))throw new Error('token');return (await e.p.getBalance(e.au.address)).toString()}
(async()=>{let fail=0;
 for(const d of dirs){compile(d);let h;try{h=await happy(d)}catch(x){h='FALHOU '+x.message.slice(0,150);fail++}console.log(d,'compila; fluxo normal, saldo final:',h)}
 for(const [id,f] of Object.entries(attacks)){const pb=dirs.find(d=>d.includes('por_bug/'+id));const fe=id==='B06'?0:FEE;const r=[await f(await env('original',fe)),await f(await env(pb,fe)),await f(await env('final',fe))];
  console.log(id,'original/por_bug/final:',r.join(' '));if(!(r[0]&&!r[1]&&!r[2]))fail++}
 // extras: caminhos novos da versao final
 let e=await env('final');let t=await e.live('x',8);await e.join(2,'x',3000);await e.mine(120);await e.tx(1,'defaultAuction',['x']);await e.tx(0,'getFee',[]);console.log('default final saldo',(await e.p.getBalance(e.au.address)).toString());
 // B06 variante taxa zero
 for(const d of ['original',dirs.find(d=>d.includes('B06'))]){e=await env(d,0);await e.live('x',50);console.log('getProfit sem lances, taxa 0',d,await e.ok(3,'getProfit',['x']))}
 console.log('falhas',fail);process.exit(0)})().catch(x=>{console.error(x);process.exit(1)});
