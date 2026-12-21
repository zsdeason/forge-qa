// Run with swift attendance.swift
import AppKit
let bitmap=NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:1280,pixelsHigh:769,bitsPerSample:8,samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
NSGraphicsContext.current=NSGraphicsContext(bitmapImageRep:bitmap)!
func ink(_ n:Int)->NSColor {NSColor(srgbRed:CGFloat(n>>16)/255,green:CGFloat((n>>8)&255)/255,blue:CGFloat(n&255)/255,alpha:1)}
func box(_ x:Int,_ y:Int,_ w:Int,_ h:Int,_ r:Int,_ color:Int){
 ink(color).setFill()
 NSBezierPath(roundedRect:NSRect(x:x,y:769-y-h,width:w,height:h),xRadius:CGFloat(r),yRadius:CGFloat(r)).fill()
}
func label(_ text:String,_ x:Int,_ y:Int,_ size:Int,_ color:Int,_ weight:NSFont.Weight = .bold){
 let style:[NSAttributedString.Key:Any]=[.font:NSFont.systemFont(ofSize:CGFloat(size),weight:weight),.foregroundColor:ink(color)]
 let s=NSAttributedString(string:text,attributes:style)
 precondition(CGFloat(x)+s.size().width < 1280)
 s.draw(at:NSPoint(x:CGFloat(x),y:769-CGFloat(y)-s.size().height))
}
let aqua=0x67ede6, white=0xf3f7ff, violet=0xb6a5ff, muted=0x98abcd
box(0,0,1280,769,0,0x080e25)
box(78,82,78,8,4,aqua)
label("Excel",78,113,65,aqua)
label("attendance",74,202,89,white,.heavy)
label("tracker",74,302,89,white,.heavy)
let scores:[Int?]=[4,nil,nil,0,5,nil]
let present=[true,true,false,true,true,false]
let values=scores.compactMap{$0}
let count=present.filter{$0}.count
let missing=count-values.count
let mean=Double(values.reduce(0,+))/Double(values.count)
precondition(count==4 && missing==1 && mean==3)
for (i,s) in scores.enumerated(){
 let a=i%3,b=i/3
 let x=724+158*a,y=114+158*b
 let c=present[i] ? (s == nil ? violet : aqua) : muted
 box(x,y,140,140,24,present[i] ? (s == nil ? 0x322762:0x10354a):0x17213e)
 label(s.map{String($0)} ?? (present[i] ? "?" : "–"),x+48,y+25,70,c)
}
box(76,494,1128,201,32,0x141f40)
for (i,item) in [("Attendance","\(count)/6",aqua),("Average",String(format:"%.2f",mean),white),("Missing score","\(missing)",violet)].enumerated(){
 let x=129+365*i
 label(item.0,x,525,31,muted,.medium)
 label(item.1,x,567,73,item.2)
 if i>0 { box(x-54,535,2,119,1,0x394365) }
}
try bitmap.representation(using:.png,properties:[:])!.write(to:URL(fileURLWithPath:"attendance.png"))
