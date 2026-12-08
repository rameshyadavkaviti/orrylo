import type {Metadata,Viewport} from "next";
import Header from "@/components/header";
import Footer from "@/components/footer";
import "./globals.css";
export const metadata:Metadata={metadataBase:new URL("https://orrylo.com"),title:{default:"ORRYLO — The world, in perspective",template:"%s | ORRYLO"},description:"News, ideas and analysis across the stories shaping our world.",openGraph:{siteName:"ORRYLO",title:"ORRYLO — The world, in perspective",description:"News, ideas and analysis across the stories shaping our world.",type:"website"},robots:{index:true,follow:true},icons:{icon:"/favicon.svg"}};
export const viewport:Viewport={themeColor:"#09080d",width:"device-width",initialScale:1};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en"><body><Header/><div className="min-h-screen">{children}</div><Footer/></body></html>}
