import type {MetadataRoute} from "next";
import {stories} from "@/lib/editorial";
export default function sitemap():MetadataRoute.Sitemap{
const fixed=["","/search","/about","/category/world","/category/technology","/category/business","/category/science","/category/culture"];
const now=new Date();
return [...fixed.map(path=>({url:"https://orrylo.com"+(path||"/"),lastModified:now,changeFrequency:path?"weekly" as const:"daily" as const,priority:path?0.7:1})),...stories.map(s=>({url:"https://orrylo.com/article/"+s.slug,lastModified:new Date(s.date+"T00:00:00Z"),changeFrequency:"monthly" as const,priority:s.featured?0.8:0.6}))];
}
