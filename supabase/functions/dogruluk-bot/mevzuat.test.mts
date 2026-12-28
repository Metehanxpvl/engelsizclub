// node supabase/functions/dogruluk-bot/mevzuat.test.mts  (ağ ve anahtar gerekmez)
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const oku=(f:string)=>fs.readFileSync(new URL(f,import.meta.url),'utf8');
let kaldi=0; const t=(ad:string,ok:boolean)=>{console.log(ok?'GECTI':'KALDI','|',ad); if(!ok)kaldi++};
t('üç bottaki mevzuat.ts aynı', new Set(['./mevzuat.ts','../idea-bot/mevzuat.ts','../reels-bot/mevzuat.ts'].map(oku)).size===1);
const veri:any={bilgi_gecerlilik:[{kayit:'hak:evde-bakim',son_tarih:'2026-12-31',tutarlar:['15.755','450']}],bilgi_dayanak:[{kayit:'bilgi:5',belge_kod:'5510',madde:'Madde 28'}],mevzuat_degisiklik:[] as any[],
 mevzuat_belge:[{kod:'5510',url:'u',kontrol_tarihi:'2026-12-28T10:00:00Z'}],
 app_rights:[{id:'evde-bakim',title:'Evde bakım yardımı maaşı',amount:'₺15.755 / ay',description:'Bakım yapan yakına ödenir',son_guncelleme:'2026-12-28',dosya:{kimler:[{metin:'tam bağımlı raporu'}]}}],
 destek_sorgu_urunler:[], bot_bilgi_bankasi:[{id:5,baslik:'Engelli emekliliği',metin:'yıl ve prim günü',kaynak:'5510',kaynak_tarihi:'2026-12-28'}]};
const madde=[{id:7,belge_kod:'5510',belge:'5510 sayılı Sosyal Sigortalar ve Genel Sağlık Sigortası Kanunu',madde:'Madde 28',metin:'Yaşlılık aylığı çalışma gücü prim günü emekli'}];
const D:any={from:(x:string)=>{const q:any={};for(const m of ['select','is','in','eq','limit','order'])q[m]=()=>q;q.then=(f:any)=>f({data:veri[x],error:veri[x]===null?{message:'x'}:null});return q},rpc:async()=>({data:madde,error:null})};
const M:any=await import(new URL('./mevzuat.ts',import.meta.url).href);
const once=await M.guvenlik(D,'2026-12-31'), sonra=await M.guvenlik(D,'2027-01-01');
t('31 Aralık: tutar duruyor', M.temizle(once,'hak:evde-bakim','₺15.755 / ay')==='₺15.755 / ay');
t('1 Ocak: tutar siliniyor', !M.temizle(sonra,'hak:evde-bakim','₺15.755 / ay').includes('15.755'));
t('115.755 ve 15.755,50 başka rakamdır', M.eskiTutarBul(sonra,'115.755 TL, 15.755,50 TL').length===0);
t('cümle sonundaki tutar bulunuyor', M.eskiTutarBul(sonra,'Aylık 15.755.').length===1);
t('450 gibi küçük rakam genel listede yok', !sonra.eskiTutarlar.includes('450'));
veri.mevzuat_degisiklik=[{belge_kod:'5510',madde:'Madde 28'}];
t('maddesi değişen kayıt kilitleniyor', M.temizle(await M.guvenlik(D,'2026-12-31'),'bilgi:5','x')===null);
veri.mevzuat_degisiklik=[]; const g0=veri.bilgi_gecerlilik; veri.bilgi_gecerlilik=null;
t('geçerlilik okunamazsa hata veriyor', await M.guvenlik(D).then(()=>false,()=>true)); veri.bilgi_gecerlilik=g0;
t('kısa ad: kanun', M.kisaAd(madde[0].belge,'Madde 28')==='5510 sayılı Kanun, Madde 28');
t('kısa ad: yönetmelik ve KHK kanun sanılmıyor', M.kisaAd('2022 sayılı Kanun aylık bağlanması yönetmeliği','Madde 17')==='2022 sayılı Kanun aylık bağlanması yönetmeliği, Madde 17'&&M.kisaAd('652 sayılı KHK (özel eğitim desteği)','Madde 43')==='652 sayılı KHK, Madde 43');
t('kısa ad: tebliğ', M.kisaAd('ÖTV (II) Sayılı Liste Uygulama Genel Tebliği','II/C 1.3.2 (Ek:RG-22/4/2026-33232) Ortopedik').endsWith(', II/C 1.3.2'));
// kanit.ts: sahte veritabanıyla
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dk-')); fs.writeFileSync(path.join(dir,'mevzuat.ts'),oku('./mevzuat.ts'));
(globalThis as any).D=D; (globalThis as any).Deno={env:{get:()=>''}};
fs.writeFileSync(path.join(dir,'ortak.ts'),'export type Any=any; export const db=()=>(globalThis as any).D; export const kisa=(s:any,n:number)=>String(s??"").slice(0,n);');
fs.writeFileSync(path.join(dir,'research.ts'),'export const candidates=async()=>[]; export const readOfficial=async()=>[];');
fs.writeFileSync(path.join(dir,'kanit.ts'),oku('./kanit.ts').replace(/type Kanit = /,'type Kanit = ').replace('import { type Any, db, kisa }','import { db, kisa }').replace('const EUTILS','type Any = any;\nconst EUTILS'));
const K:any=await import(pathToFileURL(path.join(dir,'kanit.ts')).href);
const gercek=Date.now; 
const id=[{no:1,metin:'Evde bakım maaşı 15.755 TL',tur:'tutar',arama:'evde bakım'},{no:2,metin:'Emekli aylığı için prim günü ve çalışma gücü aranır',tur:'sart',arama:'yaşlılık aylığı prim'}];
Date.now=()=>Date.parse('2027-01-05T10:00:00Z');
const r=await K.kanitTopla(id); Date.now=gercek;
t('kanun arşivi kanıt oluyor', r.kanitlar.some((k:any)=>k.kaynak.startsWith('Kanun arşivi: 5510')));
t('Ocak ayında eski tutar yakalanıyor', r.eski[1]?.[0]==='15.755');
const s=K.sonucDuzelt(id,[{no:1,durum:'dogrulandi',kanit:r.iddiaKanit[1]}],r.iddiaKanit,r.kanitlar,Date.parse('2027-01-05'),r.eski);
t('eski tutar yapay zekâ onaylasa da kırmızı', s[0].durum==='celisiyor');
const kaynak=oku('./index.ts'); const fn=kaynak.slice(kaynak.indexOf('export function ilkJson'),kaynak.indexOf("/** Gemini'ye metin")).replace('export ','').replace('t: string): Any','t)').replace(/;\s*$/,'');
const ilkJson=new Function(fn+';return ilkJson')();
t('sonunda fazla yazı olan cevap okunuyor', ilkJson('Tamam: {"a":[{"b":"} \\" {"}]}\n}\nnot {x}').a[0].b==='} " {');
t('yarım cevap hata veriyor', (()=>{try{ilkJson('{"a":[');return false}catch{return true}})());
process.exit(kaldi?1:0);
