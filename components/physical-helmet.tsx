'use client';
import {useEffect,useRef,useState} from 'react';
import styles from './physical-helmet.module.css';

/** Racing helmet; bounded spring simulation runs only while moving and visible. */
export default function PhysicalHelmet(){
 const root=useRef<HTMLButtonElement>(null);
 const [celebrating,setCelebrating]=useState(false);
 useEffect(()=>{
  const el=root.current;if(!el)return;
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const limited=(navigator.hardwareConcurrency||4)<=2;
  const slot=root.current?.parentElement;
  const panel=el.closest<HTMLElement>('.race-cover-visual');
  if(!slot||!panel)return;
  type Press = {id:number;x:number;y:number;anchorX:number;anchorY:number;time:number;vx:number;vy:number};
  const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value));
  const measureRadius=()=>{
   const anchor=slot.getBoundingClientRect(),edge=panel.getBoundingClientRect();
   const compact=anchor.width<130,inset=compact?16:22;
   return Math.max(0,Math.min(compact?64:96,anchor.left-edge.left-inset,edge.right-anchor.right-inset,
    anchor.top-edge.top-inset,edge.bottom-anchor.bottom-inset));
  };
  const limitVector=(x:number,y:number,radius:number)=>{
   const length=Math.hypot(x,y);
   const factor=length>radius?radius/length:1;
   return [x*factor,y*factor] as const;
  };
  let visible=false,frame=0,last=0,x=0,y=0,vx=0,vy=0,tx=0,ty=0;
  let idle:ReturnType<typeof setTimeout>|undefined;
  let press:Press|null=null, radius=0, tracking=false, hoverBlockedUntil=0;
  let dragged=false,streak=0,lastActivation=0;
  let celebration:ReturnType<typeof setTimeout>|null=null;
  const clearCelebration=()=>{
   if(celebration===null)return;
   clearTimeout(celebration);
   celebration=null;
   setCelebrating(false);
  };
  const paint=()=>{
   const tilt=clamp(x*.1+y*.06,-15,15);
   const stretch=Math.min(Math.hypot(vx,vy)/5100,.105);
   el.style.transform=x||y||stretch?`translate3d(${x}px,${y}px,0) rotate(${tilt}deg) scale(${1+stretch},${1-stretch*.65})`:'none';
  };
  const stop=()=>{cancelAnimationFrame(frame);frame=0;last=0;clearTimeout(idle);};
  const tick=(time:number)=>{
   frame=0;
   if(!visible||document.hidden||motion.matches)return;
   const dt=Math.min((time-(last||time-16))/1000,.024);
   last=time;
   const stiffness=tracking?255:145;
   const damping=tracking?26:10.5;
   vx+=((tx-x)*stiffness-vx*damping)*dt;
   vy+=((ty-y)*stiffness-vy*damping)*dt;
   const nextX=x+vx*dt,nextY=y+vy*dt;
   [x,y]=limitVector(nextX,nextY,radius);
   if(x!==nextX||y!==nextY){
    const length=Math.hypot(nextX,nextY);
    const nx=nextX/length,ny=nextY/length;
    const outward=Math.max(0,vx*nx+vy*ny);
    vx-=outward*1.16*nx;
    vy-=outward*1.16*ny;
   }
   if(Math.abs(x-tx)+Math.abs(y-ty)+Math.abs(vx)+Math.abs(vy)<.35){
    x=tx;y=ty;vx=vy=0;last=0;
   }else frame=requestAnimationFrame(tick);
   paint();
  };
  const wake=()=>{if(visible&&!document.hidden&&!motion.matches&&!frame)frame=requestAnimationFrame(tick);};
  const release=()=>{
   tx=ty=0;tracking=false;
   el.dataset.dragging='false';
   wake();
  };
  const down=(e:PointerEvent)=>{
   if(press||!e.isPrimary||e.button!==0)return;
   radius=measureRadius();
   press={id:e.pointerId,x:e.clientX,y:e.clientY,anchorX:x,anchorY:y,time:e.timeStamp,vx:0,vy:0};
   dragged=false;
   el.setPointerCapture(e.pointerId);
   if(motion.matches)return;
   tracking=true;
   tx=x;ty=y;vx=vy=0;
   el.dataset.dragging='true';
   clearTimeout(idle);
  };
  const move=(e:PointerEvent)=>{
   if(press?.id===e.pointerId){
    const dx=e.clientX-press.x,dy=e.clientY-press.y;
    dragged||=Math.hypot(dx,dy)>8;
    if(!tracking)return;
    const distance=Math.hypot(dx,dy);
    const scale=distance?radius*Math.tanh(distance/(30+radius*.72))/distance:0;
    const [nextX,nextY]=limitVector(press.anchorX+dx*scale,press.anchorY+dy*scale,radius);
    const dt=clamp(e.timeStamp-press.time,8,55)/1000;
    [press.vx,press.vy]=limitVector(press.vx*.28+(nextX-tx)/dt*.72,press.vy*.28+(nextY-ty)/dt*.72,1050);
    press.time=e.timeStamp;
    tx=nextX;ty=nextY;
    wake();
   }else if(!press&&e.pointerType==='mouse'&&!limited&&performance.now()>hoverBlockedUntil){
    const rect=slot.getBoundingClientRect();
    [tx,ty]=limitVector((e.clientX-rect.left-rect.width/2)*.14,(e.clientY-rect.top-rect.height/2)*.14,radius);
    wake();
   }
  };
  const up=(e:PointerEvent)=>{
   if(press?.id!==e.pointerId)return;
   const cancelled=e.type==='pointercancel'||e.type==='lostpointercapture';
   dragged||=cancelled||Math.hypot(e.clientX-press.x,e.clientY-press.y)>8;
   if(dragged)streak=0;
   if(tracking&&dragged&&!cancelled&&e.timeStamp-press.time<90){
    [vx,vy]=limitVector(vx*.4+press.vx*.82,vy*.4+press.vy*.82,950);
   }
   if(dragged)hoverBlockedUntil=performance.now()+520;
   press=null;
   release();
   if(!cancelled&&el.hasPointerCapture(e.pointerId))el.releasePointerCapture(e.pointerId);
  };
  const leave=()=>{if(!tracking)release();};
  const impulse=(dx:number,dy=0)=>{
   if(motion.matches||tracking)return;
   radius=measureRadius();
   vx=dx*355;vy=dy*355;
   wake();
  };
  const key=(e:KeyboardEvent)=>{
   if(e.repeat&&(e.key==='Enter'||e.key===' ')){e.preventDefault();return;}
   if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();impulse(e.key==='ArrowLeft'?-1:1);}
   if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();impulse(0,e.key==='ArrowUp'?-1:1);}
  };
  const activate=(e:MouseEvent)=>{
   if(e.detail===0)impulse(-1);
   if((e.detail>0&&dragged)||celebration!==null)return;
   const now=performance.now();
   streak=now-lastActivation<=1000?streak+1:1;
   lastActivation=now;
   if(streak!==5)return;
   streak=0;
   setCelebrating(true);
   celebration=setTimeout(clearCelebration,3100);
  };
  const idleKick=()=>{
   if(!limited&&visible&&!document.hidden&&!motion.matches&&!tracking&&Math.abs(x)+Math.abs(y)<2){
    radius=measureRadius();vx=-39;vy=-54;wake();
   }
  };
  const reset=()=>{
   const pointer=press?.id;
   stop();press=null;tracking=false;tx=ty=x=y=vx=vy=0;
   if(pointer!=null&&el.hasPointerCapture(pointer))el.releasePointerCapture(pointer);
   el.dataset.dragging='false';
   paint();
  };
  const observer=new IntersectionObserver(([entry])=>{
   visible=entry.isIntersecting;
   if(visible){clearTimeout(idle);idle=setTimeout(idleKick,8000);}
   else{clearCelebration();streak=0;reset();}
  });
  observer.observe(slot);
  const resize=new ResizeObserver(()=>{
   radius=measureRadius();
   [tx,ty]=limitVector(tx,ty,radius);
   if(x||y)wake();
  });
  resize.observe(panel);
  const visibility=()=>{if(document.hidden){clearCelebration();streak=0;reset();}};
  const handlers={
   pointerdown:down,pointermove:move,pointerup:up,pointercancel:up,lostpointercapture:up,pointerleave:leave,keydown:key,click:activate
  } satisfies {[K in keyof HTMLElementEventMap]?: (event:HTMLElementEventMap[K])=>void};
  for(const [name,handler] of Object.entries(handlers))el.addEventListener(name,handler as EventListener);
  document.addEventListener('visibilitychange',visibility);
  motion.addEventListener('change',reset);
  return()=>{
   if(celebration!==null)clearTimeout(celebration);
   stop();observer.disconnect();resize.disconnect();
   for(const [name,handler] of Object.entries(handlers))el.removeEventListener(name,handler as EventListener);
   document.removeEventListener('visibilitychange',visibility);
   motion.removeEventListener('change',reset);
  };
 },[]);
 return <><button data-helmet ref={root} className={styles.helmet} type="button" aria-label="互动赛车头盔：拖动后松手回弹，方向键或回车轻推" title="拖动头盔，松手回弹"><img src="/helmet-racing.webp" alt="" width={480} height={480} draggable={false} decoding="async" /></button>
 <div className={styles.announcement} role="status">
  {celebrating && <span className={styles.celebration}>
   <span className={styles.startLights} aria-hidden="true">{[0,1,2,3,4].map(light=><i key={light}/>)}</span>
   <span className={styles.speedLines} aria-hidden="true"/>
   <strong>PIT LANE PASS</strong>
   <span className={styles.unlocked}>维修区通行证已解锁</span>
  </span>}
 </div>
 </>;
}
