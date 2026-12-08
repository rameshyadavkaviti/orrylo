"use client";
import {useState} from "react";
import Link from "next/link";
import {Menu,X,Search} from "lucide-react";
const links=[["World","/category/world"],["Technology","/category/technology"],["Business","/category/business"],["Science","/category/science"],["Culture","/category/culture"]];
export default function Header(){
 const [open,setOpen]=useState(false);
 return <header className="sticky top-0 z-50 border-b masthead-border bg-[#f8f7f3]/95 backdrop-blur">
  <div className="shell flex h-[68px] items-center justify-between gap-4">
   <Link href="/" aria-label="ORRYLO home" className="flex items-center gap-2">
    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#102c29] text-[13px] font-black tracking-tight text-white">O.</span>
    <span className="serif text-[25px] font-bold tracking-[-.06em]">ORRYLO</span>
   </Link>
   <nav className="hidden items-center gap-7 md:flex" aria-label="Main navigation">{links.map(([label,href])=><Link key={href} href={href} className="text-[13px] font-semibold text-[#4c5853] transition hover:text-[#08786e]">{label}</Link>)}</nav>
   <div className="flex items-center gap-2">
    <Link href="/search" aria-label="Search" className="hidden rounded-full p-2 text-[#45534e] hover:bg-[#e9eee9] sm:inline-flex"><Search size={19}/></Link>
    <Link href="/search" className="hidden rounded-full bg-[#138f82] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#08786e] sm:inline-flex">Search stories</Link>
    <button type="button" onClick={()=>setOpen(v=>!v)} aria-label={open?"Close menu":"Open menu"} aria-expanded={open} className="rounded-lg border border-[#d8ddd7] p-2 md:hidden">{open?<X size={20}/>:<Menu size={20}/>}</button>
   </div>
  </div>
  {open&&<nav className="shell grid grid-cols-2 gap-1 border-t masthead-border py-3 md:hidden" aria-label="Mobile navigation">{links.map(([label,href])=><Link key={href} href={href} onClick={()=>setOpen(false)} className="rounded-lg px-3 py-3 text-sm font-semibold hover:bg-[#e9eee9]">{label}</Link>)}<Link href="/search" onClick={()=>setOpen(false)} className="col-span-2 flex items-center gap-2 rounded-lg px-3 py-3 text-sm font-semibold text-[#08786e]"><Search size={16}/> Search all stories</Link></nav>}
 </header>;
}
