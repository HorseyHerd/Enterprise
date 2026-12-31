var $n=Object.defineProperty;var Jn=(n,t)=>{for(var e in t)$n(n,e,{get:t[e],enumerable:!0})};import{BufferAttribute as Oi,Box3 as zn,FrontSide as Rn}from"three";var me=2;var We=Math.pow(2,-24),Vt=Symbol("SKIP_GENERATION");import{BufferAttribute as Qn}from"three";function he(n){return n.index?n.index.count:n.attributes.position.count}function K(n){return he(n)/3}function xe(n,t=ArrayBuffer){return n>65535?new Uint32Array(new t(4*n)):new Uint16Array(new t(2*n))}function je(n,t){if(!n.index){let e=n.attributes.position.count,i=t.useSharedArrayBuffer?SharedArrayBuffer:ArrayBuffer,o=xe(e,i);n.setIndex(new Qn(o,1));for(let c=0;c<e;c++)o[c]=c}}function ye(n,t){let e=K(n),i=t||n.drawRange,o=i.start/3,c=(i.start+i.count)/3,s=Math.max(0,o),a=Math.min(e,c)-s;return[{offset:Math.floor(s),count:Math.floor(a)}]}function be(n,t){if(!n.groups||!n.groups.length)return ye(n,t);let e=[],i=new Set,o=t||n.drawRange,c=o.start/3,s=(o.start+o.count)/3;for(let r of n.groups){let p=r.start/3,f=(r.start+r.count)/3;i.add(Math.max(c,p)),i.add(Math.min(s,f))}let a=Array.from(i.values()).sort((r,p)=>r-p);for(let r=0;r<a.length-1;r++){let p=a[r],f=a[r+1];e.push({offset:Math.floor(p),count:Math.floor(f-p)})}return e}function Ke(n,t){let e=K(n),i=be(n,t).sort((s,a)=>s.offset-a.offset),o=i[i.length-1];o.count=Math.min(e-o.offset,o.count);let c=0;return i.forEach(({count:s})=>c+=s),e!==c}function Ot(n,t,e,i,o){let c=1/0,s=1/0,a=1/0,r=-1/0,p=-1/0,f=-1/0,u=1/0,l=1/0,d=1/0,T=-1/0,g=-1/0,x=-1/0;for(let m=t*6,h=(t+e)*6;m<h;m+=6){let y=n[m+0],A=n[m+1],b=y-A,v=y+A;b<c&&(c=b),v>r&&(r=v),y<u&&(u=y),y>T&&(T=y);let w=n[m+2],_=n[m+3],B=w-_,I=w+_;B<s&&(s=B),I>p&&(p=I),w<l&&(l=w),w>g&&(g=w);let P=n[m+4],S=n[m+5],D=P-S,E=P+S;D<a&&(a=D),E>f&&(f=E),P<d&&(d=P),P>x&&(x=P)}i[0]=c,i[1]=s,i[2]=a,i[3]=r,i[4]=p,i[5]=f,o[0]=u,o[1]=l,o[2]=d,o[3]=T,o[4]=g,o[5]=x}function Ze(n,t=null,e=null,i=null){let o=n.attributes.position,c=n.index?n.index.array:null,s=K(n),a=o.normalized,r;t===null?(r=new Float32Array(s*6),e=0,i=s):(r=t,e=e||0,i=i||s);let p=o.array,f=o.offset||0,u=3;o.isInterleavedBufferAttribute&&(u=o.data.stride);let l=["getX","getY","getZ"];for(let d=e;d<e+i;d++){let T=d*3,g=d*6,x=T+0,m=T+1,h=T+2;c&&(x=c[x],m=c[m],h=c[h]),a||(x=x*u+f,m=m*u+f,h=h*u+f);for(let y=0;y<3;y++){let A,b,v;a?(A=o[l[y]](x),b=o[l[y]](m),v=o[l[y]](h)):(A=p[x+y],b=p[m+y],v=p[h+y]);let w=A;b<w&&(w=b),v<w&&(w=v);let _=A;b>_&&(_=b),v>_&&(_=v);let B=(_-w)/2,I=y*2;r[g+I+0]=w+B,r[g+I+1]=B+(Math.abs(w)+B)*We}}return r}function N(n,t,e){return e.min.x=t[n],e.min.y=t[n+1],e.min.z=t[n+2],e.max.x=t[n+3],e.max.y=t[n+4],e.max.z=t[n+5],e}function Te(n){let t=-1,e=-1/0;for(let i=0;i<3;i++){let o=n[i+3]-n[i];o>e&&(e=o,t=i)}return t}function ge(n,t){t.set(n)}function Ae(n,t,e){let i,o;for(let c=0;c<3;c++){let s=c+3;i=n[c],o=t[c],e[c]=i<o?i:o,i=n[s],o=t[s],e[s]=i>o?i:o}}function _t(n,t,e){for(let i=0;i<3;i++){let o=t[n+2*i],c=t[n+2*i+1],s=o-c,a=o+c;s<e[i]&&(e[i]=s),a>e[i+3]&&(e[i+3]=a)}}function lt(n){let t=n[3]-n[0],e=n[4]-n[1],i=n[5]-n[2];return 2*(t*e+e*i+i*t)}var $=32,ni=(n,t)=>n.candidate-t.candidate,Q=new Array($).fill().map(()=>({count:0,bounds:new Float32Array(6),rightCacheBounds:new Float32Array(6),leftCacheBounds:new Float32Array(6),candidate:0})),Ht=new Float32Array(6);function Je(n,t,e,i,o,c){let s=-1,a=0;if(c===0)s=Te(t),s!==-1&&(a=(t[s]+t[s+3])/2);else if(c===1)s=Te(n),s!==-1&&(a=ii(e,i,o,s));else if(c===2){let r=lt(n),p=1.25*o,f=i*6,u=(i+o)*6;for(let l=0;l<3;l++){let d=t[l],x=(t[l+3]-d)/$;if(o<$/4){let m=[...Q];m.length=o;let h=0;for(let A=f;A<u;A+=6,h++){let b=m[h];b.candidate=e[A+2*l],b.count=0;let{bounds:v,leftCacheBounds:w,rightCacheBounds:_}=b;for(let B=0;B<3;B++)_[B]=1/0,_[B+3]=-1/0,w[B]=1/0,w[B+3]=-1/0,v[B]=1/0,v[B+3]=-1/0;_t(A,e,v)}m.sort(ni);let y=o;for(let A=0;A<y;A++){let b=m[A];for(;A+1<y&&m[A+1].candidate===b.candidate;)m.splice(A+1,1),y--}for(let A=f;A<u;A+=6){let b=e[A+2*l];for(let v=0;v<y;v++){let w=m[v];b>=w.candidate?_t(A,e,w.rightCacheBounds):(_t(A,e,w.leftCacheBounds),w.count++)}}for(let A=0;A<y;A++){let b=m[A],v=b.count,w=o-b.count,_=b.leftCacheBounds,B=b.rightCacheBounds,I=0;v!==0&&(I=lt(_)/r);let P=0;w!==0&&(P=lt(B)/r);let S=1+1.25*(I*v+P*w);S<p&&(s=l,p=S,a=b.candidate)}}else{for(let y=0;y<$;y++){let A=Q[y];A.count=0,A.candidate=d+x+y*x;let b=A.bounds;for(let v=0;v<3;v++)b[v]=1/0,b[v+3]=-1/0}for(let y=f;y<u;y+=6){let v=~~((e[y+2*l]-d)/x);v>=$&&(v=$-1);let w=Q[v];w.count++,_t(y,e,w.bounds)}let m=Q[$-1];ge(m.bounds,m.rightCacheBounds);for(let y=$-2;y>=0;y--){let A=Q[y],b=Q[y+1];Ae(A.bounds,b.rightCacheBounds,A.rightCacheBounds)}let h=0;for(let y=0;y<$-1;y++){let A=Q[y],b=A.count,v=A.bounds,_=Q[y+1].rightCacheBounds;b!==0&&(h===0?ge(v,Ht):Ae(v,Ht,Ht)),h+=b;let B=0,I=0;h!==0&&(B=lt(Ht)/r);let P=o-h;P!==0&&(I=lt(_)/r);let S=1+1.25*(B*h+I*P);S<p&&(s=l,p=S,a=A.candidate)}}}}else console.warn(`MeshBVH: Invalid build strategy value ${c} used.`);return{axis:s,pos:a}}function ii(n,t,e,i){let o=0;for(let c=t,s=t+e;c<s;c++)o+=n[c*6+i*2];return o/e}var ft=class{constructor(){this.boundingData=new Float32Array(6)}};function Qe(n,t,e,i,o,c){let s=i,a=i+o-1,r=c.pos,p=c.axis*2;for(;;){for(;s<=a&&e[s*6+p]<r;)s++;for(;s<=a&&e[a*6+p]>=r;)a--;if(s<a){for(let f=0;f<3;f++){let u=t[s*3+f];t[s*3+f]=t[a*3+f],t[a*3+f]=u}for(let f=0;f<6;f++){let u=e[s*6+f];e[s*6+f]=e[a*6+f],e[a*6+f]=u}s++,a--}else return s}}function tn(n,t,e,i,o,c){let s=i,a=i+o-1,r=c.pos,p=c.axis*2;for(;;){for(;s<=a&&e[s*6+p]<r;)s++;for(;s<=a&&e[a*6+p]>=r;)a--;if(s<a){let f=n[s];n[s]=n[a],n[a]=f;for(let u=0;u<6;u++){let l=e[s*6+u];e[s*6+u]=e[a*6+u],e[a*6+u]=l}s++,a--}else return s}}function L(n,t){return t[n+15]===65535}function R(n,t){return t[n+6]}function U(n,t){return t[n+14]}function H(n){return n+8}function O(n,t){return t[n+6]}function ut(n,t){return t[n+7]}var en,St,kt,nn,oi=Math.pow(2,32);function qt(n){return"count"in n?1:1+qt(n.left)+qt(n.right)}function on(n,t,e){return en=new Float32Array(e),St=new Uint32Array(e),kt=new Uint16Array(e),nn=new Uint8Array(e),we(n,t)}function we(n,t){let e=n/4,i=n/2,o="count"in t,c=t.boundingData;for(let s=0;s<6;s++)en[e+s]=c[s];if(o)if(t.buffer){let s=t.buffer;nn.set(new Uint8Array(s),n);for(let a=n,r=n+s.byteLength;a<r;a+=32){let p=a/2;L(p,kt)||(St[a/4+6]+=e)}return n+s.byteLength}else{let s=t.offset,a=t.count;return St[e+6]=s,kt[i+14]=a,kt[i+15]=65535,n+32}else{let s=t.left,a=t.right,r=t.splitAxis,p;if(p=we(n+32,s),p/4>oi)throw new Error("MeshBVH: Cannot store child pointer greater than 32 bits.");return St[e+6]=p/4,p=we(p,a),St[e+7]=r,p}}function si(n,t){let e=(n.index?n.index.count:n.attributes.position.count)/3,i=e>2**16,o=i?4:2,c=t?new SharedArrayBuffer(e*o):new ArrayBuffer(e*o),s=i?new Uint32Array(c):new Uint16Array(c);for(let a=0,r=s.length;a<r;a++)s[a]=a;return s}function ri(n,t,e,i,o){let{maxDepth:c,verbose:s,maxLeafTris:a,strategy:r,onProgress:p,indirect:f}=o,u=n._indirectBuffer,l=n.geometry,d=l.index?l.index.array:null,T=f?tn:Qe,g=K(l),x=new Float32Array(6),m=!1,h=new ft;return Ot(t,e,i,h.boundingData,x),A(h,e,i,x),h;function y(b){p&&p(b/g)}function A(b,v,w,_=null,B=0){if(!m&&B>=c&&(m=!0,s&&(console.warn(`MeshBVH: Max depth of ${c} reached when generating BVH. Consider increasing maxDepth.`),console.warn(l))),w<=a||B>=c)return y(v+w),b.offset=v,b.count=w,b;let I=Je(b.boundingData,_,t,v,w,r);if(I.axis===-1)return y(v+w),b.offset=v,b.count=w,b;let P=T(u,d,t,v,w,I);if(P===v||P===v+w)y(v+w),b.offset=v,b.count=w;else{b.splitAxis=I.axis;let S=new ft,D=v,E=P-v;b.left=S,Ot(t,D,E,S.boundingData,x),A(S,D,E,x,B+1);let M=new ft,V=P,J=w-E;b.right=M,Ot(t,V,J,M.boundingData,x),A(M,V,J,x,B+1)}return b}}function sn(n,t){let e=n.geometry;t.indirect&&(n._indirectBuffer=si(e,t.useSharedArrayBuffer),Ke(e,t.range)&&!t.verbose&&console.warn('MeshBVH: Provided geometry contains groups or a range that do not fully span the vertex contents while using the "indirect" option. BVH may incorrectly report intersections on unrendered portions of the geometry.')),n._indirectBuffer||je(e,t);let i=t.useSharedArrayBuffer?SharedArrayBuffer:ArrayBuffer,o=Ze(e),c=t.indirect?ye(e,t.range):be(e,t.range);n._roots=c.map(s=>{let a=ri(n,o,s.offset,s.count,t),r=qt(a),p=new i(32*r);return on(0,a,p),p})}import{Vector3 as et,Matrix4 as cn,Line3 as an}from"three";import{Vector3 as ci}from"three";var X=class{constructor(){this.min=1/0,this.max=-1/0}setFromPointsField(t,e){let i=1/0,o=-1/0;for(let c=0,s=t.length;c<s;c++){let r=t[c][e];i=r<i?r:i,o=r>o?r:o}this.min=i,this.max=o}setFromPoints(t,e){let i=1/0,o=-1/0;for(let c=0,s=e.length;c<s;c++){let a=e[c],r=t.dot(a);i=r<i?r:i,o=r>o?r:o}this.min=i,this.max=o}isSeparated(t){return this.min>t.max||t.min>this.max}};X.prototype.setFromBox=function(){let n=new ci;return function(e,i){let o=i.min,c=i.max,s=1/0,a=-1/0;for(let r=0;r<=1;r++)for(let p=0;p<=1;p++)for(let f=0;f<=1;f++){n.x=o.x*r+c.x*(1-r),n.y=o.y*p+c.y*(1-p),n.z=o.z*f+c.z*(1-f);let u=e.dot(n);s=Math.min(u,s),a=Math.max(u,a)}this.min=s,this.max=a}}();var ko=function(){let n=new X;return function(e,i){let o=e.points,c=e.satAxes,s=e.satBounds,a=i.points,r=i.satAxes,p=i.satBounds;for(let f=0;f<3;f++){let u=s[f],l=c[f];if(n.setFromPoints(l,a),u.isSeparated(n))return!1}for(let f=0;f<3;f++){let u=p[f],l=r[f];if(n.setFromPoints(l,o),u.isSeparated(n))return!1}}}();import{Triangle as pi,Vector3 as Y,Line3 as pt,Sphere as di,Plane as mi}from"three";import{Vector3 as st,Vector2 as ai,Plane as li,Line3 as fi}from"three";var ui=function(){let n=new st,t=new st,e=new st;return function(o,c,s){let a=o.start,r=n,p=c.start,f=t;e.subVectors(a,p),n.subVectors(o.end,o.start),t.subVectors(c.end,c.start);let u=e.dot(f),l=f.dot(r),d=f.dot(f),T=e.dot(r),x=r.dot(r)*d-l*l,m,h;x!==0?m=(u*l-T*d)/x:m=0,h=(u+m*l)/d,s.x=m,s.y=h}}(),It=function(){let n=new ai,t=new st,e=new st;return function(o,c,s,a){ui(o,c,n);let r=n.x,p=n.y;if(r>=0&&r<=1&&p>=0&&p<=1){o.at(r,s),c.at(p,a);return}else if(r>=0&&r<=1){p<0?c.at(0,a):c.at(1,a),o.closestPointToPoint(a,!0,s);return}else if(p>=0&&p<=1){r<0?o.at(0,s):o.at(1,s),c.closestPointToPoint(s,!0,a);return}else{let f;r<0?f=o.start:f=o.end;let u;p<0?u=c.start:u=c.end;let l=t,d=e;if(o.closestPointToPoint(u,!0,t),c.closestPointToPoint(f,!0,e),l.distanceToSquared(u)<=d.distanceToSquared(f)){s.copy(l),a.copy(u);return}else{s.copy(f),a.copy(d);return}}}}(),rn=function(){let n=new st,t=new st,e=new li,i=new fi;return function(c,s){let{radius:a,center:r}=c,{a:p,b:f,c:u}=s;if(i.start=p,i.end=f,i.closestPointToPoint(r,!0,n).distanceTo(r)<=a||(i.start=p,i.end=u,i.closestPointToPoint(r,!0,n).distanceTo(r)<=a)||(i.start=f,i.end=u,i.closestPointToPoint(r,!0,n).distanceTo(r)<=a))return!0;let g=s.getPlane(e);if(Math.abs(g.distanceToPoint(r))<=a){let m=g.projectPoint(r,t);if(s.containsPoint(m))return!0}return!1}}();var hi=1e-15;function Be(n){return Math.abs(n)<hi}var k=class extends pi{constructor(...t){super(...t),this.isExtendedTriangle=!0,this.satAxes=new Array(4).fill().map(()=>new Y),this.satBounds=new Array(4).fill().map(()=>new X),this.points=[this.a,this.b,this.c],this.sphere=new di,this.plane=new mi,this.needsUpdate=!0}intersectsSphere(t){return rn(t,this)}update(){let t=this.a,e=this.b,i=this.c,o=this.points,c=this.satAxes,s=this.satBounds,a=c[0],r=s[0];this.getNormal(a),r.setFromPoints(a,o);let p=c[1],f=s[1];p.subVectors(t,e),f.setFromPoints(p,o);let u=c[2],l=s[2];u.subVectors(e,i),l.setFromPoints(u,o);let d=c[3],T=s[3];d.subVectors(i,t),T.setFromPoints(d,o),this.sphere.setFromPoints(this.points),this.plane.setFromNormalAndCoplanarPoint(a,t),this.needsUpdate=!1}};k.prototype.closestPointToSegment=function(){let n=new Y,t=new Y,e=new pt;return function(o,c=null,s=null){let{start:a,end:r}=o,p=this.points,f,u=1/0;for(let l=0;l<3;l++){let d=(l+1)%3;e.start.copy(p[l]),e.end.copy(p[d]),It(e,o,n,t),f=n.distanceToSquared(t),f<u&&(u=f,c&&c.copy(n),s&&s.copy(t))}return this.closestPointToPoint(a,n),f=a.distanceToSquared(n),f<u&&(u=f,c&&c.copy(n),s&&s.copy(a)),this.closestPointToPoint(r,n),f=r.distanceToSquared(n),f<u&&(u=f,c&&c.copy(n),s&&s.copy(r)),Math.sqrt(u)}}();k.prototype.intersectsTriangle=function(){let n=new k,t=new Array(3),e=new Array(3),i=new X,o=new X,c=new Y,s=new Y,a=new Y,r=new Y,p=new Y,f=new pt,u=new pt,l=new pt,d=new Y;function T(g,x,m){let h=g.points,y=0,A=-1;for(let b=0;b<3;b++){let{start:v,end:w}=f;v.copy(h[b]),w.copy(h[(b+1)%3]),f.delta(s);let _=Be(x.distanceToPoint(v));if(Be(x.normal.dot(s))&&_){m.copy(f),y=2;break}let B=x.intersectLine(f,d);if(!B&&_&&d.copy(v),(B||_)&&!Be(d.distanceTo(w))){if(y<=1)(y===1?m.start:m.end).copy(d),_&&(A=y);else if(y>=2){(A===1?m.start:m.end).copy(d),y=2;break}if(y++,y===2&&A===-1)break}}return y}return function(x,m=null,h=!1){this.needsUpdate&&this.update(),x.isExtendedTriangle?x.needsUpdate&&x.update():(n.copy(x),n.update(),x=n);let y=this.plane,A=x.plane;if(Math.abs(y.normal.dot(A.normal))>1-1e-10){let b=this.satBounds,v=this.satAxes;e[0]=x.a,e[1]=x.b,e[2]=x.c;for(let B=0;B<4;B++){let I=b[B],P=v[B];if(i.setFromPoints(P,e),I.isSeparated(i))return!1}let w=x.satBounds,_=x.satAxes;t[0]=this.a,t[1]=this.b,t[2]=this.c;for(let B=0;B<4;B++){let I=w[B],P=_[B];if(i.setFromPoints(P,t),I.isSeparated(i))return!1}for(let B=0;B<4;B++){let I=v[B];for(let P=0;P<4;P++){let S=_[P];if(c.crossVectors(I,S),i.setFromPoints(c,t),o.setFromPoints(c,e),i.isSeparated(o))return!1}}return m&&(h||console.warn("ExtendedTriangle.intersectsTriangle: Triangles are coplanar which does not support an output edge. Setting edge to 0, 0, 0."),m.start.set(0,0,0),m.end.set(0,0,0)),!0}else{let b=T(this,A,u);if(b===1&&x.containsPoint(u.end))return m&&(m.start.copy(u.end),m.end.copy(u.end)),!0;if(b!==2)return!1;let v=T(x,y,l);if(v===1&&this.containsPoint(l.end))return m&&(m.start.copy(l.end),m.end.copy(l.end)),!0;if(v!==2)return!1;if(u.delta(a),l.delta(r),a.dot(r)<0){let D=l.start;l.start=l.end,l.end=D}let w=u.start.dot(a),_=u.end.dot(a),B=l.start.dot(a),I=l.end.dot(a),P=_<B,S=w<I;return w!==I&&B!==_&&P===S?!1:(m&&(p.subVectors(u.start,l.start),p.dot(a)>0?m.start.copy(u.start):m.start.copy(l.start),p.subVectors(u.end,l.end),p.dot(a)<0?m.end.copy(u.end):m.end.copy(l.end)),!0)}}}();k.prototype.distanceToPoint=function(){let n=new Y;return function(e){return this.closestPointToPoint(e,n),e.distanceTo(n)}}();k.prototype.distanceToTriangle=function(){let n=new Y,t=new Y,e=["a","b","c"],i=new pt,o=new pt;return function(s,a=null,r=null){let p=a||r?i:null;if(this.intersectsTriangle(s,p))return(a||r)&&(a&&p.getCenter(a),r&&p.getCenter(r)),0;let f=1/0;for(let u=0;u<3;u++){let l,d=e[u],T=s[d];this.closestPointToPoint(T,n),l=T.distanceToSquared(n),l<f&&(f=l,a&&a.copy(n),r&&r.copy(T));let g=this[d];s.closestPointToPoint(g,n),l=g.distanceToSquared(n),l<f&&(f=l,a&&a.copy(g),r&&r.copy(n))}for(let u=0;u<3;u++){let l=e[u],d=e[(u+1)%3];i.set(this[l],this[d]);for(let T=0;T<3;T++){let g=e[T],x=e[(T+1)%3];o.set(s[g],s[x]),It(i,o,n,t);let m=n.distanceToSquared(t);m<f&&(f=m,a&&a.copy(n),r&&r.copy(t))}}return Math.sqrt(f)}}();var z=class{constructor(t,e,i){this.isOrientedBox=!0,this.min=new et,this.max=new et,this.matrix=new cn,this.invMatrix=new cn,this.points=new Array(8).fill().map(()=>new et),this.satAxes=new Array(3).fill().map(()=>new et),this.satBounds=new Array(3).fill().map(()=>new X),this.alignedSatBounds=new Array(3).fill().map(()=>new X),this.needsUpdate=!1,t&&this.min.copy(t),e&&this.max.copy(e),i&&this.matrix.copy(i)}set(t,e,i){this.min.copy(t),this.max.copy(e),this.matrix.copy(i),this.needsUpdate=!0}copy(t){this.min.copy(t.min),this.max.copy(t.max),this.matrix.copy(t.matrix),this.needsUpdate=!0}};z.prototype.update=function(){return function(){let t=this.matrix,e=this.min,i=this.max,o=this.points;for(let p=0;p<=1;p++)for(let f=0;f<=1;f++)for(let u=0;u<=1;u++){let l=1*p|2*f|4*u,d=o[l];d.x=p?i.x:e.x,d.y=f?i.y:e.y,d.z=u?i.z:e.z,d.applyMatrix4(t)}let c=this.satBounds,s=this.satAxes,a=o[0];for(let p=0;p<3;p++){let f=s[p],u=c[p],l=1<<p,d=o[l];f.subVectors(a,d),u.setFromPoints(f,o)}let r=this.alignedSatBounds;r[0].setFromPointsField(o,"x"),r[1].setFromPointsField(o,"y"),r[2].setFromPointsField(o,"z"),this.invMatrix.copy(this.matrix).invert(),this.needsUpdate=!1}}();z.prototype.intersectsBox=function(){let n=new X;return function(e){this.needsUpdate&&this.update();let i=e.min,o=e.max,c=this.satBounds,s=this.satAxes,a=this.alignedSatBounds;if(n.min=i.x,n.max=o.x,a[0].isSeparated(n)||(n.min=i.y,n.max=o.y,a[1].isSeparated(n))||(n.min=i.z,n.max=o.z,a[2].isSeparated(n)))return!1;for(let r=0;r<3;r++){let p=s[r],f=c[r];if(n.setFromBox(p,e),f.isSeparated(n))return!1}return!0}}();z.prototype.intersectsTriangle=function(){let n=new k,t=new Array(3),e=new X,i=new X,o=new et;return function(s){this.needsUpdate&&this.update(),s.isExtendedTriangle?s.needsUpdate&&s.update():(n.copy(s),n.update(),s=n);let a=this.satBounds,r=this.satAxes;t[0]=s.a,t[1]=s.b,t[2]=s.c;for(let l=0;l<3;l++){let d=a[l],T=r[l];if(e.setFromPoints(T,t),d.isSeparated(e))return!1}let p=s.satBounds,f=s.satAxes,u=this.points;for(let l=0;l<3;l++){let d=p[l],T=f[l];if(e.setFromPoints(T,u),d.isSeparated(e))return!1}for(let l=0;l<3;l++){let d=r[l];for(let T=0;T<4;T++){let g=f[T];if(o.crossVectors(d,g),e.setFromPoints(o,t),i.setFromPoints(o,u),e.isSeparated(i))return!1}}return!0}}();z.prototype.closestPointToPoint=function(){return function(t,e){return this.needsUpdate&&this.update(),e.copy(t).applyMatrix4(this.invMatrix).clamp(this.min,this.max).applyMatrix4(this.matrix),e}}();z.prototype.distanceToPoint=function(){let n=new et;return function(e){return this.closestPointToPoint(e,n),e.distanceTo(n)}}();z.prototype.distanceToBox=function(){let n=["x","y","z"],t=new Array(12).fill().map(()=>new an),e=new Array(12).fill().map(()=>new an),i=new et,o=new et;return function(s,a=0,r=null,p=null){if(this.needsUpdate&&this.update(),this.intersectsBox(s))return(r||p)&&(s.getCenter(o),this.closestPointToPoint(o,i),s.closestPointToPoint(i,o),r&&r.copy(i),p&&p.copy(o)),0;let f=a*a,u=s.min,l=s.max,d=this.points,T=1/0;for(let x=0;x<8;x++){let m=d[x];o.copy(m).clamp(u,l);let h=m.distanceToSquared(o);if(h<T&&(T=h,r&&r.copy(m),p&&p.copy(o),h<f))return Math.sqrt(h)}let g=0;for(let x=0;x<3;x++)for(let m=0;m<=1;m++)for(let h=0;h<=1;h++){let y=(x+1)%3,A=(x+2)%3,b=m<<y|h<<A,v=1<<x|m<<y|h<<A,w=d[b],_=d[v];t[g].set(w,_);let I=n[x],P=n[y],S=n[A],D=e[g],E=D.start,M=D.end;E[I]=u[I],E[P]=m?u[P]:l[P],E[S]=h?u[S]:l[P],M[I]=l[I],M[P]=m?u[P]:l[P],M[S]=h?u[S]:l[P],g++}for(let x=0;x<=1;x++)for(let m=0;m<=1;m++)for(let h=0;h<=1;h++){o.x=x?l.x:u.x,o.y=m?l.y:u.y,o.z=h?l.z:u.z,this.closestPointToPoint(o,i);let y=o.distanceToSquared(i);if(y<T&&(T=y,r&&r.copy(i),p&&p.copy(o),y<f))return Math.sqrt(y)}for(let x=0;x<12;x++){let m=t[x];for(let h=0;h<12;h++){let y=e[h];It(m,y,i,o);let A=i.distanceToSquared(o);if(A<T&&(T=A,r&&r.copy(i),p&&p.copy(o),A<f))return Math.sqrt(A)}}return Math.sqrt(T)}}();var nt=class{constructor(t){this._getNewPrimitive=t,this._primitives=[]}getPrimitive(){let t=this._primitives;return t.length===0?this._getNewPrimitive():t.pop()}releasePrimitive(t){this._primitives.push(t)}};var _e=class extends nt{constructor(){super(()=>new k)}},G=new _e;import{Box3 as xi}from"three";var Se=class{constructor(){this.float32Array=null,this.uint16Array=null,this.uint32Array=null;let t=[],e=null;this.setBuffer=i=>{e&&t.push(e),e=i,this.float32Array=new Float32Array(i),this.uint16Array=new Uint16Array(i),this.uint32Array=new Uint32Array(i)},this.clearBuffer=()=>{e=null,this.float32Array=null,this.uint16Array=null,this.uint32Array=null,t.length!==0&&this.setBuffer(t.pop())}}},F=new Se;var it,mt,dt=[],Xt=new nt(()=>new xi);function fn(n,t,e,i,o,c){it=Xt.getPrimitive(),mt=Xt.getPrimitive(),dt.push(it,mt),F.setBuffer(n._roots[t]);let s=Ie(0,n.geometry,e,i,o,c);F.clearBuffer(),Xt.releasePrimitive(it),Xt.releasePrimitive(mt),dt.pop(),dt.pop();let a=dt.length;return a>0&&(mt=dt[a-1],it=dt[a-2]),s}function Ie(n,t,e,i,o=null,c=0,s=0){let{float32Array:a,uint16Array:r,uint32Array:p}=F,f=n*2;if(L(f,r)){let l=R(n,p),d=U(f,r);return N(n,a,it),i(l,d,!1,s,c+n,it)}else{let I=function(S){let{uint16Array:D,uint32Array:E}=F,M=S*2;for(;!L(M,D);)S=H(S),M=S*2;return R(S,E)},P=function(S){let{uint16Array:D,uint32Array:E}=F,M=S*2;for(;!L(M,D);)S=O(S,E),M=S*2;return R(S,E)+U(M,D)},l=H(n),d=O(n,p),T=l,g=d,x,m,h,y;if(o&&(h=it,y=mt,N(T,a,h),N(g,a,y),x=o(h),m=o(y),m<x)){T=d,g=l;let S=x;x=m,m=S,h=y}h||(h=it,N(T,a,h));let A=L(T*2,r),b=e(h,A,x,s+1,c+T),v;if(b===2){let S=I(T),E=P(T)-S;v=i(S,E,!0,s+1,c+T,h)}else v=b&&Ie(T,t,e,i,o,c,s+1);if(v)return!0;y=mt,N(g,a,y);let w=L(g*2,r),_=e(y,w,m,s+1,c+g),B;if(_===2){let S=I(g),E=P(g)-S;B=i(S,E,!0,s+1,c+g,y)}else B=_&&Ie(g,t,e,i,o,c,s+1);return!!B}}import{Vector3 as un}from"three";var Pt=new un,Pe=new un;function pn(n,t,e={},i=0,o=1/0){let c=i*i,s=o*o,a=1/0,r=null;if(n.shapecast({boundsTraverseOrder:f=>(Pt.copy(t).clamp(f.min,f.max),Pt.distanceToSquared(t)),intersectsBounds:(f,u,l)=>l<a&&l<s,intersectsTriangle:(f,u)=>{f.closestPointToPoint(t,Pt);let l=t.distanceToSquared(Pt);return l<a&&(Pe.copy(Pt),a=l,r=u),l<c}}),a===1/0)return null;let p=Math.sqrt(a);return e.point?e.point.copy(Pe):e.point=Pe.clone(),e.distance=p,e.faceIndex=r,e}import{Vector3 as Z,Vector2 as Ft,Triangle as Dt,DoubleSide as yi,BackSide as bi,REVISION as Ti}from"three";var gi=parseInt(Ti)>=169,rt=new Z,ct=new Z,at=new Z,Wt=new Ft,jt=new Ft,Kt=new Ft,dn=new Z,mn=new Z,hn=new Z,Et=new Z;function Ai(n,t,e,i,o,c,s,a){let r;if(c===bi?r=n.intersectTriangle(i,e,t,!0,o):r=n.intersectTriangle(t,e,i,c!==yi,o),r===null)return null;let p=n.origin.distanceTo(o);return p<s||p>a?null:{distance:p,point:o.clone()}}function vi(n,t,e,i,o,c,s,a,r,p,f){rt.fromBufferAttribute(t,c),ct.fromBufferAttribute(t,s),at.fromBufferAttribute(t,a);let u=Ai(n,rt,ct,at,Et,r,p,f);if(u){let l=new Z;Dt.getBarycoord(Et,rt,ct,at,l),i&&(Wt.fromBufferAttribute(i,c),jt.fromBufferAttribute(i,s),Kt.fromBufferAttribute(i,a),u.uv=Dt.getInterpolation(Et,rt,ct,at,Wt,jt,Kt,new Ft)),o&&(Wt.fromBufferAttribute(o,c),jt.fromBufferAttribute(o,s),Kt.fromBufferAttribute(o,a),u.uv1=Dt.getInterpolation(Et,rt,ct,at,Wt,jt,Kt,new Ft)),e&&(dn.fromBufferAttribute(e,c),mn.fromBufferAttribute(e,s),hn.fromBufferAttribute(e,a),u.normal=Dt.getInterpolation(Et,rt,ct,at,dn,mn,hn,new Z),u.normal.dot(n.direction)>0&&u.normal.multiplyScalar(-1));let d={a:c,b:s,c:a,normal:new Z,materialIndex:0};Dt.getNormal(rt,ct,at,d.normal),u.face=d,u.faceIndex=c,gi&&(u.barycoord=l)}return u}function ht(n,t,e,i,o,c,s){let a=i*3,r=a+0,p=a+1,f=a+2,u=n.index;n.index&&(r=u.getX(r),p=u.getX(p),f=u.getX(f));let{position:l,normal:d,uv:T,uv1:g}=n.attributes,x=vi(e,l,d,T,g,r,p,f,t,c,s);return x?(x.faceIndex=i,o&&o.push(x),x):null}import{Vector2 as ys,Vector3 as bs,Triangle as Ts}from"three";function C(n,t,e,i){let o=n.a,c=n.b,s=n.c,a=t,r=t+1,p=t+2;e&&(a=e.getX(a),r=e.getX(r),p=e.getX(p)),o.x=i.getX(a),o.y=i.getY(a),o.z=i.getZ(a),c.x=i.getX(r),c.y=i.getY(r),c.z=i.getZ(r),s.x=i.getX(p),s.y=i.getY(p),s.z=i.getZ(p)}function xn(n,t,e,i,o,c,s,a){let{geometry:r,_indirectBuffer:p}=n;for(let f=i,u=i+o;f<u;f++)ht(r,t,e,f,c,s,a)}function yn(n,t,e,i,o,c,s){let{geometry:a,_indirectBuffer:r}=n,p=1/0,f=null;for(let u=i,l=i+o;u<l;u++){let d;d=ht(a,t,e,u,null,c,s),d&&d.distance<p&&(f=d,p=d.distance)}return f}function bn(n,t,e,i,o,c,s){let{geometry:a}=e,{index:r}=a,p=a.attributes.position;for(let f=n,u=t+n;f<u;f++){let l;if(l=f,C(s,l*3,r,p),s.needsUpdate=!0,i(s,l,o,c))return!0}return!1}function Tn(n,t=null){t&&Array.isArray(t)&&(t=new Set(t));let e=n.geometry,i=e.index?e.index.array:null,o=e.attributes.position,c,s,a,r,p=0,f=n._roots;for(let l=0,d=f.length;l<d;l++)c=f[l],s=new Uint32Array(c),a=new Uint16Array(c),r=new Float32Array(c),u(0,p),p+=c.byteLength;function u(l,d,T=!1){let g=l*2;if(a[g+15]===65535){let m=s[l+6],h=a[g+14],y=1/0,A=1/0,b=1/0,v=-1/0,w=-1/0,_=-1/0;for(let B=3*m,I=3*(m+h);B<I;B++){let P=i[B],S=o.getX(P),D=o.getY(P),E=o.getZ(P);S<y&&(y=S),S>v&&(v=S),D<A&&(A=D),D>w&&(w=D),E<b&&(b=E),E>_&&(_=E)}return r[l+0]!==y||r[l+1]!==A||r[l+2]!==b||r[l+3]!==v||r[l+4]!==w||r[l+5]!==_?(r[l+0]=y,r[l+1]=A,r[l+2]=b,r[l+3]=v,r[l+4]=w,r[l+5]=_,!0):!1}else{let m=l+8,h=s[l+6],y=m+d,A=h+d,b=T,v=!1,w=!1;t?b||(v=t.has(y),w=t.has(A),b=!v&&!w):(v=!0,w=!0);let _=b||v,B=b||w,I=!1;_&&(I=u(m,d,b));let P=!1;B&&(P=u(h,d,b));let S=I||P;if(S)for(let D=0;D<3;D++){let E=m+D,M=h+D,V=r[E],J=r[E+3],wt=r[M],Bt=r[M+3];r[l+D]=V<wt?V:wt,r[l+D+3]=J>Bt?J:Bt}return S}}}function W(n,t,e,i,o){let c,s,a,r,p,f,u=1/e.direction.x,l=1/e.direction.y,d=1/e.direction.z,T=e.origin.x,g=e.origin.y,x=e.origin.z,m=t[n],h=t[n+3],y=t[n+1],A=t[n+3+1],b=t[n+2],v=t[n+3+2];return u>=0?(c=(m-T)*u,s=(h-T)*u):(c=(h-T)*u,s=(m-T)*u),l>=0?(a=(y-g)*l,r=(A-g)*l):(a=(A-g)*l,r=(y-g)*l),c>r||a>s||((a>c||isNaN(c))&&(c=a),(r<s||isNaN(s))&&(s=r),d>=0?(p=(b-x)*d,f=(v-x)*d):(p=(v-x)*d,f=(b-x)*d),c>f||p>s)?!1:((p>c||c!==c)&&(c=p),(f<s||s!==s)&&(s=f),c<=o&&s>=i)}function gn(n,t,e,i,o,c,s,a){let{geometry:r,_indirectBuffer:p}=n;for(let f=i,u=i+o;f<u;f++){let l=p?p[f]:f;ht(r,t,e,l,c,s,a)}}function An(n,t,e,i,o,c,s){let{geometry:a,_indirectBuffer:r}=n,p=1/0,f=null;for(let u=i,l=i+o;u<l;u++){let d;d=ht(a,t,e,r?r[u]:u,null,c,s),d&&d.distance<p&&(f=d,p=d.distance)}return f}function vn(n,t,e,i,o,c,s){let{geometry:a}=e,{index:r}=a,p=a.attributes.position;for(let f=n,u=t+n;f<u;f++){let l;if(l=e.resolveTriangleIndex(f),C(s,l*3,r,p),s.needsUpdate=!0,i(s,l,o,c))return!0}return!1}function wn(n,t,e,i,o,c,s){F.setBuffer(n._roots[t]),De(0,n,e,i,o,c,s),F.clearBuffer()}function De(n,t,e,i,o,c,s){let{float32Array:a,uint16Array:r,uint32Array:p}=F,f=n*2;if(L(f,r)){let l=R(n,p),d=U(f,r);xn(t,e,i,l,d,o,c,s)}else{let l=H(n);W(l,a,i,c,s)&&De(l,t,e,i,o,c,s);let d=O(n,p);W(d,a,i,c,s)&&De(d,t,e,i,o,c,s)}}var wi=["x","y","z"];function Bn(n,t,e,i,o,c){F.setBuffer(n._roots[t]);let s=Ee(0,n,e,i,o,c);return F.clearBuffer(),s}function Ee(n,t,e,i,o,c){let{float32Array:s,uint16Array:a,uint32Array:r}=F,p=n*2;if(L(p,a)){let u=R(n,r),l=U(p,a);return yn(t,e,i,u,l,o,c)}else{let u=ut(n,r),l=wi[u],T=i.direction[l]>=0,g,x;T?(g=H(n),x=O(n,r)):(g=O(n,r),x=H(n));let h=W(g,s,i,o,c)?Ee(g,t,e,i,o,c):null;if(h){let b=h.point[l];if(T?b<=s[x+u]:b>=s[x+u+3])return h}let A=W(x,s,i,o,c)?Ee(x,t,e,i,o,c):null;return h&&A?h.distance<=A.distance?h:A:h||A||null}}import{Box3 as Bi,Matrix4 as _i}from"three";var Zt=new Bi,xt=new k,yt=new k,Mt=new _i,_n=new z,$t=new z;function Sn(n,t,e,i){F.setBuffer(n._roots[t]);let o=Fe(0,n,e,i);return F.clearBuffer(),o}function Fe(n,t,e,i,o=null){let{float32Array:c,uint16Array:s,uint32Array:a}=F,r=n*2;if(o===null&&(e.boundingBox||e.computeBoundingBox(),_n.set(e.boundingBox.min,e.boundingBox.max,i),o=_n),L(r,s)){let f=t.geometry,u=f.index,l=f.attributes.position,d=e.index,T=e.attributes.position,g=R(n,a),x=U(r,s);if(Mt.copy(i).invert(),e.boundsTree)return N(n,c,$t),$t.matrix.copy(Mt),$t.needsUpdate=!0,e.boundsTree.shapecast({intersectsBounds:h=>$t.intersectsBox(h),intersectsTriangle:h=>{h.a.applyMatrix4(i),h.b.applyMatrix4(i),h.c.applyMatrix4(i),h.needsUpdate=!0;for(let y=g*3,A=(x+g)*3;y<A;y+=3)if(C(yt,y,u,l),yt.needsUpdate=!0,h.intersectsTriangle(yt))return!0;return!1}});for(let m=g*3,h=(x+g)*3;m<h;m+=3){C(xt,m,u,l),xt.a.applyMatrix4(Mt),xt.b.applyMatrix4(Mt),xt.c.applyMatrix4(Mt),xt.needsUpdate=!0;for(let y=0,A=d.count;y<A;y+=3)if(C(yt,y,d,T),yt.needsUpdate=!0,xt.intersectsTriangle(yt))return!0}}else{let f=n+8,u=a[n+6];return N(f,c,Zt),!!(o.intersectsBox(Zt)&&Fe(f,t,e,i,o)||(N(u,c,Zt),o.intersectsBox(Zt)&&Fe(u,t,e,i,o)))}}import{Matrix4 as Si,Vector3 as Qt}from"three";var Jt=new Si,Me=new z,Nt=new z,Ii=new Qt,Pi=new Qt,Di=new Qt,Ei=new Qt;function In(n,t,e,i={},o={},c=0,s=1/0){t.boundingBox||t.computeBoundingBox(),Me.set(t.boundingBox.min,t.boundingBox.max,e),Me.needsUpdate=!0;let a=n.geometry,r=a.attributes.position,p=a.index,f=t.attributes.position,u=t.index,l=G.getPrimitive(),d=G.getPrimitive(),T=Ii,g=Pi,x=null,m=null;o&&(x=Di,m=Ei);let h=1/0,y=null,A=null;return Jt.copy(e).invert(),Nt.matrix.copy(Jt),n.shapecast({boundsTraverseOrder:b=>Me.distanceToBox(b),intersectsBounds:(b,v,w)=>w<h&&w<s?(v&&(Nt.min.copy(b.min),Nt.max.copy(b.max),Nt.needsUpdate=!0),!0):!1,intersectsRange:(b,v)=>{if(t.boundsTree)return t.boundsTree.shapecast({boundsTraverseOrder:_=>Nt.distanceToBox(_),intersectsBounds:(_,B,I)=>I<h&&I<s,intersectsRange:(_,B)=>{for(let I=_,P=_+B;I<P;I++){C(d,3*I,u,f),d.a.applyMatrix4(e),d.b.applyMatrix4(e),d.c.applyMatrix4(e),d.needsUpdate=!0;for(let S=b,D=b+v;S<D;S++){C(l,3*S,p,r),l.needsUpdate=!0;let E=l.distanceToTriangle(d,T,x);if(E<h&&(g.copy(T),m&&m.copy(x),h=E,y=S,A=I),E<c)return!0}}}});{let w=K(t);for(let _=0,B=w;_<B;_++){C(d,3*_,u,f),d.a.applyMatrix4(e),d.b.applyMatrix4(e),d.c.applyMatrix4(e),d.needsUpdate=!0;for(let I=b,P=b+v;I<P;I++){C(l,3*I,p,r),l.needsUpdate=!0;let S=l.distanceToTriangle(d,T,x);if(S<h&&(g.copy(T),m&&m.copy(x),h=S,y=I,A=_),S<c)return!0}}}}}),G.releasePrimitive(l),G.releasePrimitive(d),h===1/0?null:(i.point?i.point.copy(g):i.point=g.clone(),i.distance=h,i.faceIndex=y,o&&(o.point?o.point.copy(m):o.point=m.clone(),o.point.applyMatrix4(Jt),g.applyMatrix4(Jt),o.distance=g.sub(o.point).length(),o.faceIndex=A),i)}function Pn(n,t=null){t&&Array.isArray(t)&&(t=new Set(t));let e=n.geometry,i=e.index?e.index.array:null,o=e.attributes.position,c,s,a,r,p=0,f=n._roots;for(let l=0,d=f.length;l<d;l++)c=f[l],s=new Uint32Array(c),a=new Uint16Array(c),r=new Float32Array(c),u(0,p),p+=c.byteLength;function u(l,d,T=!1){let g=l*2;if(a[g+15]===65535){let m=s[l+6],h=a[g+14],y=1/0,A=1/0,b=1/0,v=-1/0,w=-1/0,_=-1/0;for(let B=m,I=m+h;B<I;B++){let P=3*n.resolveTriangleIndex(B);for(let S=0;S<3;S++){let D=P+S;D=i?i[D]:D;let E=o.getX(D),M=o.getY(D),V=o.getZ(D);E<y&&(y=E),E>v&&(v=E),M<A&&(A=M),M>w&&(w=M),V<b&&(b=V),V>_&&(_=V)}}return r[l+0]!==y||r[l+1]!==A||r[l+2]!==b||r[l+3]!==v||r[l+4]!==w||r[l+5]!==_?(r[l+0]=y,r[l+1]=A,r[l+2]=b,r[l+3]=v,r[l+4]=w,r[l+5]=_,!0):!1}else{let m=l+8,h=s[l+6],y=m+d,A=h+d,b=T,v=!1,w=!1;t?b||(v=t.has(y),w=t.has(A),b=!v&&!w):(v=!0,w=!0);let _=b||v,B=b||w,I=!1;_&&(I=u(m,d,b));let P=!1;B&&(P=u(h,d,b));let S=I||P;if(S)for(let D=0;D<3;D++){let E=m+D,M=h+D,V=r[E],J=r[E+3],wt=r[M],Bt=r[M+3];r[l+D]=V<wt?V:wt,r[l+D+3]=J>Bt?J:Bt}return S}}}function Dn(n,t,e,i,o,c,s){F.setBuffer(n._roots[t]),Ne(0,n,e,i,o,c,s),F.clearBuffer()}function Ne(n,t,e,i,o,c,s){let{float32Array:a,uint16Array:r,uint32Array:p}=F,f=n*2;if(L(f,r)){let l=R(n,p),d=U(f,r);gn(t,e,i,l,d,o,c,s)}else{let l=H(n);W(l,a,i,c,s)&&Ne(l,t,e,i,o,c,s);let d=O(n,p);W(d,a,i,c,s)&&Ne(d,t,e,i,o,c,s)}}var Fi=["x","y","z"];function En(n,t,e,i,o,c){F.setBuffer(n._roots[t]);let s=Ce(0,n,e,i,o,c);return F.clearBuffer(),s}function Ce(n,t,e,i,o,c){let{float32Array:s,uint16Array:a,uint32Array:r}=F,p=n*2;if(L(p,a)){let u=R(n,r),l=U(p,a);return An(t,e,i,u,l,o,c)}else{let u=ut(n,r),l=Fi[u],T=i.direction[l]>=0,g,x;T?(g=H(n),x=O(n,r)):(g=O(n,r),x=H(n));let h=W(g,s,i,o,c)?Ce(g,t,e,i,o,c):null;if(h){let b=h.point[l];if(T?b<=s[x+u]:b>=s[x+u+3])return h}let A=W(x,s,i,o,c)?Ce(x,t,e,i,o,c):null;return h&&A?h.distance<=A.distance?h:A:h||A||null}}import{Box3 as Mi,Matrix4 as Ni}from"three";var te=new Mi,bt=new k,Tt=new k,Ct=new Ni,Fn=new z,ee=new z;function Mn(n,t,e,i){F.setBuffer(n._roots[t]);let o=Le(0,n,e,i);return F.clearBuffer(),o}function Le(n,t,e,i,o=null){let{float32Array:c,uint16Array:s,uint32Array:a}=F,r=n*2;if(o===null&&(e.boundingBox||e.computeBoundingBox(),Fn.set(e.boundingBox.min,e.boundingBox.max,i),o=Fn),L(r,s)){let f=t.geometry,u=f.index,l=f.attributes.position,d=e.index,T=e.attributes.position,g=R(n,a),x=U(r,s);if(Ct.copy(i).invert(),e.boundsTree)return N(n,c,ee),ee.matrix.copy(Ct),ee.needsUpdate=!0,e.boundsTree.shapecast({intersectsBounds:h=>ee.intersectsBox(h),intersectsTriangle:h=>{h.a.applyMatrix4(i),h.b.applyMatrix4(i),h.c.applyMatrix4(i),h.needsUpdate=!0;for(let y=g,A=x+g;y<A;y++)if(C(Tt,3*t.resolveTriangleIndex(y),u,l),Tt.needsUpdate=!0,h.intersectsTriangle(Tt))return!0;return!1}});for(let m=g,h=x+g;m<h;m++){let y=t.resolveTriangleIndex(m);C(bt,3*y,u,l),bt.a.applyMatrix4(Ct),bt.b.applyMatrix4(Ct),bt.c.applyMatrix4(Ct),bt.needsUpdate=!0;for(let A=0,b=d.count;A<b;A+=3)if(C(Tt,A,d,T),Tt.needsUpdate=!0,bt.intersectsTriangle(Tt))return!0}}else{let f=n+8,u=a[n+6];return N(f,c,te),!!(o.intersectsBox(te)&&Le(f,t,e,i,o)||(N(u,c,te),o.intersectsBox(te)&&Le(u,t,e,i,o)))}}import{Matrix4 as Ci,Vector3 as ie}from"three";var ne=new Ci,Re=new z,Lt=new z,Li=new ie,Ri=new ie,Ui=new ie,zi=new ie;function Nn(n,t,e,i={},o={},c=0,s=1/0){t.boundingBox||t.computeBoundingBox(),Re.set(t.boundingBox.min,t.boundingBox.max,e),Re.needsUpdate=!0;let a=n.geometry,r=a.attributes.position,p=a.index,f=t.attributes.position,u=t.index,l=G.getPrimitive(),d=G.getPrimitive(),T=Li,g=Ri,x=null,m=null;o&&(x=Ui,m=zi);let h=1/0,y=null,A=null;return ne.copy(e).invert(),Lt.matrix.copy(ne),n.shapecast({boundsTraverseOrder:b=>Re.distanceToBox(b),intersectsBounds:(b,v,w)=>w<h&&w<s?(v&&(Lt.min.copy(b.min),Lt.max.copy(b.max),Lt.needsUpdate=!0),!0):!1,intersectsRange:(b,v)=>{if(t.boundsTree){let w=t.boundsTree;return w.shapecast({boundsTraverseOrder:_=>Lt.distanceToBox(_),intersectsBounds:(_,B,I)=>I<h&&I<s,intersectsRange:(_,B)=>{for(let I=_,P=_+B;I<P;I++){let S=w.resolveTriangleIndex(I);C(d,3*S,u,f),d.a.applyMatrix4(e),d.b.applyMatrix4(e),d.c.applyMatrix4(e),d.needsUpdate=!0;for(let D=b,E=b+v;D<E;D++){let M=n.resolveTriangleIndex(D);C(l,3*M,p,r),l.needsUpdate=!0;let V=l.distanceToTriangle(d,T,x);if(V<h&&(g.copy(T),m&&m.copy(x),h=V,y=D,A=I),V<c)return!0}}}})}else{let w=K(t);for(let _=0,B=w;_<B;_++){C(d,3*_,u,f),d.a.applyMatrix4(e),d.b.applyMatrix4(e),d.c.applyMatrix4(e),d.needsUpdate=!0;for(let I=b,P=b+v;I<P;I++){let S=n.resolveTriangleIndex(I);C(l,3*S,p,r),l.needsUpdate=!0;let D=l.distanceToTriangle(d,T,x);if(D<h&&(g.copy(T),m&&m.copy(x),h=D,y=I,A=_),D<c)return!0}}}}}),G.releasePrimitive(l),G.releasePrimitive(d),h===1/0?null:(i.point?i.point.copy(g):i.point=g.clone(),i.distance=h,i.faceIndex=y,o&&(o.point?o.point.copy(m):o.point=m.clone(),o.point.applyMatrix4(ne),g.applyMatrix4(ne),o.distance=g.sub(o.point).length(),o.faceIndex=A),i)}function Cn(){return typeof SharedArrayBuffer<"u"}import{Box3 as Ut,Matrix4 as Vi}from"three";var Rt=new F.constructor,oe=new F.constructor,ot=new nt(()=>new Ut),gt=new Ut,At=new Ut,Ue=new Ut,ze=new Ut,Ve=!1;function Ln(n,t,e,i){if(Ve)throw new Error("MeshBVH: Recursive calls to bvhcast not supported.");Ve=!0;let o=n._roots,c=t._roots,s,a=0,r=0,p=new Vi().copy(e).invert();for(let f=0,u=o.length;f<u;f++){Rt.setBuffer(o[f]),r=0;let l=ot.getPrimitive();N(0,Rt.float32Array,l),l.applyMatrix4(p);for(let d=0,T=c.length;d<T&&(oe.setBuffer(c[d]),s=j(0,0,e,p,i,a,r,0,0,l),oe.clearBuffer(),r+=c[d].length,!s);d++);if(ot.releasePrimitive(l),Rt.clearBuffer(),a+=o[f].length,s)break}return Ve=!1,s}function j(n,t,e,i,o,c=0,s=0,a=0,r=0,p=null,f=!1){let u,l;f?(u=oe,l=Rt):(u=Rt,l=oe);let d=u.float32Array,T=u.uint32Array,g=u.uint16Array,x=l.float32Array,m=l.uint32Array,h=l.uint16Array,y=n*2,A=t*2,b=L(y,g),v=L(A,h),w=!1;if(v&&b)f?w=o(R(t,m),U(t*2,h),R(n,T),U(n*2,g),r,s+t,a,c+n):w=o(R(n,T),U(n*2,g),R(t,m),U(t*2,h),a,c+n,r,s+t);else if(v){let _=ot.getPrimitive();N(t,x,_),_.applyMatrix4(e);let B=H(n),I=O(n,T);N(B,d,gt),N(I,d,At);let P=_.intersectsBox(gt),S=_.intersectsBox(At);w=P&&j(t,B,i,e,o,s,c,r,a+1,_,!f)||S&&j(t,I,i,e,o,s,c,r,a+1,_,!f),ot.releasePrimitive(_)}else{let _=H(t),B=O(t,m);N(_,x,Ue),N(B,x,ze);let I=p.intersectsBox(Ue),P=p.intersectsBox(ze);if(I&&P)w=j(n,_,e,i,o,c,s,a,r+1,p,f)||j(n,B,e,i,o,c,s,a,r+1,p,f);else if(I)if(b)w=j(n,_,e,i,o,c,s,a,r+1,p,f);else{let S=ot.getPrimitive();S.copy(Ue).applyMatrix4(e);let D=H(n),E=O(n,T);N(D,d,gt),N(E,d,At);let M=S.intersectsBox(gt),V=S.intersectsBox(At);w=M&&j(_,D,i,e,o,s,c,r,a+1,S,!f)||V&&j(_,E,i,e,o,s,c,r,a+1,S,!f),ot.releasePrimitive(S)}else if(P)if(b)w=j(n,B,e,i,o,c,s,a,r+1,p,f);else{let S=ot.getPrimitive();S.copy(ze).applyMatrix4(e);let D=H(n),E=O(n,T);N(D,d,gt),N(E,d,At);let M=S.intersectsBox(gt),V=S.intersectsBox(At);w=M&&j(B,D,i,e,o,s,c,r,a+1,S,!f)||V&&j(B,E,i,e,o,s,c,r,a+1,S,!f),ot.releasePrimitive(S)}}return w}var se=new z,Un=new zn,Hi={strategy:0,maxDepth:40,maxLeafTris:10,useSharedArrayBuffer:!1,setBoundingBox:!0,onProgress:null,indirect:!1,verbose:!0,range:null},vt=class n{static serialize(t,e={}){e={cloneBuffers:!0,...e};let i=t.geometry,o=t._roots,c=t._indirectBuffer,s=i.getIndex(),a;return e.cloneBuffers?a={roots:o.map(r=>r.slice()),index:s?s.array.slice():null,indirectBuffer:c?c.slice():null}:a={roots:o,index:s?s.array:null,indirectBuffer:c},a}static deserialize(t,e,i={}){i={setIndex:!0,indirect:!!t.indirectBuffer,...i};let{index:o,roots:c,indirectBuffer:s}=t,a=new n(e,{...i,[Vt]:!0});if(a._roots=c,a._indirectBuffer=s||null,i.setIndex){let r=e.getIndex();if(r===null){let p=new Oi(t.index,1,!1);e.setIndex(p)}else r.array!==o&&(r.array.set(o),r.needsUpdate=!0)}return a}get indirect(){return!!this._indirectBuffer}constructor(t,e={}){if(t.isBufferGeometry){if(t.index&&t.index.isInterleavedBufferAttribute)throw new Error("MeshBVH: InterleavedBufferAttribute is not supported for the index attribute.")}else throw new Error("MeshBVH: Only BufferGeometries are supported.");if(e=Object.assign({...Hi,[Vt]:!1},e),e.useSharedArrayBuffer&&!Cn())throw new Error("MeshBVH: SharedArrayBuffer is not available.");this.geometry=t,this._roots=null,this._indirectBuffer=null,e[Vt]||(sn(this,e),!t.boundingBox&&e.setBoundingBox&&(t.boundingBox=this.getBoundingBox(new zn))),this.resolveTriangleIndex=e.indirect?i=>this._indirectBuffer[i]:i=>i}refit(t=null){return(this.indirect?Pn:Tn)(this,t)}traverse(t,e=0){let i=this._roots[e],o=new Uint32Array(i),c=new Uint16Array(i);s(0);function s(a,r=0){let p=a*2,f=c[p+15]===65535;if(f){let u=o[a+6],l=c[p+14];t(r,f,new Float32Array(i,a*4,6),u,l)}else{let u=a+32/4,l=o[a+6],d=o[a+7];t(r,f,new Float32Array(i,a*4,6),d)||(s(u,r+1),s(l,r+1))}}}raycast(t,e=Rn,i=0,o=1/0){let c=this._roots,s=this.geometry,a=[],r=e.isMaterial,p=Array.isArray(e),f=s.groups,u=r?e.side:e,l=this.indirect?Dn:wn;for(let d=0,T=c.length;d<T;d++){let g=p?e[f[d].materialIndex].side:u,x=a.length;if(l(this,d,g,t,a,i,o),p){let m=f[d].materialIndex;for(let h=x,y=a.length;h<y;h++)a[h].face.materialIndex=m}}return a}raycastFirst(t,e=Rn,i=0,o=1/0){let c=this._roots,s=this.geometry,a=e.isMaterial,r=Array.isArray(e),p=null,f=s.groups,u=a?e.side:e,l=this.indirect?En:Bn;for(let d=0,T=c.length;d<T;d++){let g=r?e[f[d].materialIndex].side:u,x=l(this,d,g,t,i,o);x!=null&&(p==null||x.distance<p.distance)&&(p=x,r&&(x.face.materialIndex=f[d].materialIndex))}return p}intersectsGeometry(t,e){let i=!1,o=this._roots,c=this.indirect?Mn:Sn;for(let s=0,a=o.length;s<a&&(i=c(this,s,t,e),!i);s++);return i}shapecast(t){let e=G.getPrimitive(),i=this.indirect?vn:bn,{boundsTraverseOrder:o,intersectsBounds:c,intersectsRange:s,intersectsTriangle:a}=t;if(s&&a){let u=s;s=(l,d,T,g,x)=>u(l,d,T,g,x)?!0:i(l,d,this,a,T,g,e)}else s||(a?s=(u,l,d,T)=>i(u,l,this,a,d,T,e):s=(u,l,d)=>d);let r=!1,p=0,f=this._roots;for(let u=0,l=f.length;u<l;u++){let d=f[u];if(r=fn(this,u,c,s,o,p),r)break;p+=d.byteLength}return G.releasePrimitive(e),r}bvhcast(t,e,i){let{intersectsRanges:o,intersectsTriangles:c}=i,s=G.getPrimitive(),a=this.geometry.index,r=this.geometry.attributes.position,p=this.indirect?T=>{let g=this.resolveTriangleIndex(T);C(s,g*3,a,r)}:T=>{C(s,T*3,a,r)},f=G.getPrimitive(),u=t.geometry.index,l=t.geometry.attributes.position,d=t.indirect?T=>{let g=t.resolveTriangleIndex(T);C(f,g*3,u,l)}:T=>{C(f,T*3,u,l)};if(c){let T=(g,x,m,h,y,A,b,v)=>{for(let w=m,_=m+h;w<_;w++){d(w),f.a.applyMatrix4(e),f.b.applyMatrix4(e),f.c.applyMatrix4(e),f.needsUpdate=!0;for(let B=g,I=g+x;B<I;B++)if(p(B),s.needsUpdate=!0,c(s,f,B,w,y,A,b,v))return!0}return!1};if(o){let g=o;o=function(x,m,h,y,A,b,v,w){return g(x,m,h,y,A,b,v,w)?!0:T(x,m,h,y,A,b,v,w)}}else o=T}return Ln(this,t,e,o)}intersectsBox(t,e){return se.set(t.min,t.max,e),se.needsUpdate=!0,this.shapecast({intersectsBounds:i=>se.intersectsBox(i),intersectsTriangle:i=>se.intersectsTriangle(i)})}intersectsSphere(t){return this.shapecast({intersectsBounds:e=>t.intersectsBox(e),intersectsTriangle:e=>e.intersectsSphere(t)})}closestPointToGeometry(t,e,i={},o={},c=0,s=1/0){return(this.indirect?Nn:In)(this,t,e,i,o,c,s)}closestPointToPoint(t,e={},i=0,o=1/0){return pn(this,t,e,i,o)}getBoundingBox(t){return t.makeEmpty(),this._roots.forEach(i=>{N(0,new Float32Array(i),Un),t.union(Un)}),t}};import{Ray as ki,Matrix4 as qi,Mesh as kn,Vector3 as qn,Sphere as Gi,BatchedMesh as Xi,REVISION as Yi}from"three";function Oe(n,t,e){return n===null?null:(n.point.applyMatrix4(t.matrixWorld),n.distance=n.point.distanceTo(e.ray.origin),n.object=t,n)}var sc=parseInt(Yi)>=166,re=new ki,Vn=new qn,On=new qi,Wi=kn.prototype.raycast,ji=Xi.prototype.raycast,Hn=new qn,q=new kn,ce=[];function Ki(n,t){this.isBatchedMesh?Zi.call(this,n,t):$i.call(this,n,t)}function Zi(n,t){if(this.boundsTrees){let e=this.boundsTrees,i=this._drawInfo||this._instanceInfo,o=this._drawRanges||this._geometryInfo,c=this.matrixWorld;q.material=this.material,q.geometry=this.geometry;let s=q.geometry.boundsTree,a=q.geometry.drawRange;q.geometry.boundingSphere===null&&(q.geometry.boundingSphere=new Gi);for(let r=0,p=i.length;r<p;r++){if(!this.getVisibleAt(r))continue;let f=i[r].geometryIndex;if(q.geometry.boundsTree=e[f],this.getMatrixAt(r,q.matrixWorld).premultiply(c),!q.geometry.boundsTree){this.getBoundingBoxAt(f,q.geometry.boundingBox),this.getBoundingSphereAt(f,q.geometry.boundingSphere);let u=o[f];q.geometry.setDrawRange(u.start,u.count)}q.raycast(n,ce);for(let u=0,l=ce.length;u<l;u++){let d=ce[u];d.object=this,d.batchId=r,t.push(d)}ce.length=0}q.geometry.boundsTree=s,q.geometry.drawRange=a,q.material=null,q.geometry=null}else ji.call(this,n,t)}function $i(n,t){if(this.geometry.boundsTree){if(this.material===void 0)return;On.copy(this.matrixWorld).invert(),re.copy(n.ray).applyMatrix4(On),Hn.setFromMatrixScale(this.matrixWorld),Vn.copy(re.direction).multiply(Hn);let e=Vn.length(),i=n.near/e,o=n.far/e,c=this.geometry.boundsTree;if(n.firstHitOnly===!0){let s=Oe(c.raycastFirst(re,this.material,i,o),this,n);s&&t.push(s)}else{let s=c.raycast(re,this.material,i,o);for(let a=0,r=s.length;a<r;a++){let p=Oe(s[a],this,n);p&&t.push(p)}}}else Wi.call(this,n,t)}function Ji(n={}){return this.boundsTree=new vt(this,n),this.boundsTree}function Qi(){this.boundsTree=null}import{DataTexture as jn,FloatType as lo,UnsignedIntType as fo,RGBAFormat as uo,RGIntegerFormat as po,NearestFilter as pe,BufferAttribute as mo}from"three";import{DataTexture as to,FloatType as ae,IntType as He,UnsignedIntType as le,ByteType as Gn,UnsignedByteType as Xn,ShortType as eo,UnsignedShortType as no,RedFormat as io,RGFormat as oo,RGBAFormat as ke,RedIntegerFormat as so,RGIntegerFormat as ro,RGBAIntegerFormat as qe,NearestFilter as Yn}from"three";function co(n){switch(n){case 1:return"R";case 2:return"RG";case 3:return"RGBA";case 4:return"RGBA"}throw new Error}function ao(n){switch(n){case 1:return io;case 2:return oo;case 3:return ke;case 4:return ke}}function Wn(n){switch(n){case 1:return so;case 2:return ro;case 3:return qe;case 4:return qe}}var fe=class extends to{constructor(){super(),this.minFilter=Yn,this.magFilter=Yn,this.generateMipmaps=!1,this.overrideItemSize=null,this._forcedType=null}updateFrom(t){let e=this.overrideItemSize,i=t.itemSize,o=t.count;if(e!==null){if(i*o%e!==0)throw new Error("VertexAttributeTexture: overrideItemSize must divide evenly into buffer length.");t.itemSize=e,t.count=o*i/e}let c=t.itemSize,s=t.count,a=t.normalized,r=t.array.constructor,p=r.BYTES_PER_ELEMENT,f=this._forcedType,u=c;if(f===null)switch(r){case Float32Array:f=ae;break;case Uint8Array:case Uint16Array:case Uint32Array:f=le;break;case Int8Array:case Int16Array:case Int32Array:f=He;break}let l,d,T,g,x=co(c);switch(f){case ae:T=1,d=ao(c),a&&p===1?(g=r,x+="8",r===Uint8Array?l=Xn:(l=Gn,x+="_SNORM")):(g=Float32Array,x+="32F",l=ae);break;case He:x+=p*8+"I",T=a?Math.pow(2,r.BYTES_PER_ELEMENT*8-1):1,d=Wn(c),p===1?(g=Int8Array,l=Gn):p===2?(g=Int16Array,l=eo):(g=Int32Array,l=He);break;case le:x+=p*8+"UI",T=a?Math.pow(2,r.BYTES_PER_ELEMENT*8-1):1,d=Wn(c),p===1?(g=Uint8Array,l=Xn):p===2?(g=Uint16Array,l=no):(g=Uint32Array,l=le);break}u===3&&(d===ke||d===qe)&&(u=4);let m=Math.ceil(Math.sqrt(s))||1,h=u*m*m,y=new g(h),A=t.normalized;t.normalized=!1;for(let b=0;b<s;b++){let v=u*b;y[v]=t.getX(b)/T,c>=2&&(y[v+1]=t.getY(b)/T),c>=3&&(y[v+2]=t.getZ(b)/T,u===4&&(y[v+3]=1)),c>=4&&(y[v+3]=t.getW(b)/T)}t.normalized=A,this.internalFormat=x,this.format=d,this.type=l,this.image.width=m,this.image.height=m,this.image.data=y,this.needsUpdate=!0,this.dispose(),t.itemSize=i,t.count=o}},ue=class extends fe{constructor(){super(),this._forcedType=le}};var zt=class extends fe{constructor(){super(),this._forcedType=ae}};var Ge=class{constructor(){this.index=new ue,this.position=new zt,this.bvhBounds=new jn,this.bvhContents=new jn,this._cachedIndexAttr=null,this.index.overrideItemSize=3}updateFrom(t){let{geometry:e}=t;if(xo(t,this.bvhBounds,this.bvhContents),this.position.updateFrom(e.attributes.position),t.indirect){let i=t._indirectBuffer;if(this._cachedIndexAttr===null||this._cachedIndexAttr.count!==i.length)if(e.index)this._cachedIndexAttr=e.index.clone();else{let o=xe(he(e));this._cachedIndexAttr=new mo(o,1,!1)}ho(e,i,this._cachedIndexAttr),this.index.updateFrom(this._cachedIndexAttr)}else this.index.updateFrom(e.index)}dispose(){let{index:t,position:e,bvhBounds:i,bvhContents:o}=this;t&&t.dispose(),e&&e.dispose(),i&&i.dispose(),o&&o.dispose()}};function ho(n,t,e){let i=e.array,o=n.index?n.index.array:null;for(let c=0,s=t.length;c<s;c++){let a=3*c,r=3*t[c];for(let p=0;p<3;p++)i[a+p]=o?o[r+p]:r+p}}function xo(n,t,e){let i=n._roots;if(i.length!==1)throw new Error("MeshBVHUniformStruct: Multi-root BVHs not supported.");let o=i[0],c=new Uint16Array(o),s=new Uint32Array(o),a=new Float32Array(o),r=o.byteLength/32,p=2*Math.ceil(Math.sqrt(r/2)),f=new Float32Array(4*p*p),u=Math.ceil(Math.sqrt(r)),l=new Uint32Array(2*u*u);for(let d=0;d<r;d++){let T=d*32/4,g=T*2,x=T;for(let m=0;m<3;m++)f[8*d+0+m]=a[x+0+m],f[8*d+4+m]=a[x+3+m];if(L(g,c)){let m=U(g,c),h=R(T,s),y=4294901760|m;l[d*2+0]=y,l[d*2+1]=h}else{let m=4*O(T,s)/32,h=ut(T,s);l[d*2+0]=h,l[d*2+1]=m}}t.image.data=f,t.image.width=p,t.image.height=p,t.format=uo,t.type=lo,t.internalFormat="RGBA32F",t.minFilter=pe,t.magFilter=pe,t.generateMipmaps=!1,t.needsUpdate=!0,t.dispose(),e.image.data=l,e.image.width=u,e.image.height=u,e.format=po,e.type=fo,e.internalFormat="RG32UI",e.minFilter=pe,e.magFilter=pe,e.generateMipmaps=!1,e.needsUpdate=!0,e.dispose()}var de={};Jn(de,{bvh_distance_functions:()=>Kn,bvh_ray_functions:()=>Ye,bvh_struct_definitions:()=>Zn,common_functions:()=>Xe});var Xe=`

// A stack of uint32 indices can can store the indices for
// a perfectly balanced tree with a depth up to 31. Lower stack
// depth gets higher performance.
//
// However not all trees are balanced. Best value to set this to
// is the trees max depth.
#ifndef BVH_STACK_DEPTH
#define BVH_STACK_DEPTH 60
#endif

#ifndef INFINITY
#define INFINITY 1e20
#endif

// Utilities
uvec4 uTexelFetch1D( usampler2D tex, uint index ) {

	uint width = uint( textureSize( tex, 0 ).x );
	uvec2 uv;
	uv.x = index % width;
	uv.y = index / width;

	return texelFetch( tex, ivec2( uv ), 0 );

}

ivec4 iTexelFetch1D( isampler2D tex, uint index ) {

	uint width = uint( textureSize( tex, 0 ).x );
	uvec2 uv;
	uv.x = index % width;
	uv.y = index / width;

	return texelFetch( tex, ivec2( uv ), 0 );

}

vec4 texelFetch1D( sampler2D tex, uint index ) {

	uint width = uint( textureSize( tex, 0 ).x );
	uvec2 uv;
	uv.x = index % width;
	uv.y = index / width;

	return texelFetch( tex, ivec2( uv ), 0 );

}

vec4 textureSampleBarycoord( sampler2D tex, vec3 barycoord, uvec3 faceIndices ) {

	return
		barycoord.x * texelFetch1D( tex, faceIndices.x ) +
		barycoord.y * texelFetch1D( tex, faceIndices.y ) +
		barycoord.z * texelFetch1D( tex, faceIndices.z );

}

void ndcToCameraRay(
	vec2 coord, mat4 cameraWorld, mat4 invProjectionMatrix,
	out vec3 rayOrigin, out vec3 rayDirection
) {

	// get camera look direction and near plane for camera clipping
	vec4 lookDirection = cameraWorld * vec4( 0.0, 0.0, - 1.0, 0.0 );
	vec4 nearVector = invProjectionMatrix * vec4( 0.0, 0.0, - 1.0, 1.0 );
	float near = abs( nearVector.z / nearVector.w );

	// get the camera direction and position from camera matrices
	vec4 origin = cameraWorld * vec4( 0.0, 0.0, 0.0, 1.0 );
	vec4 direction = invProjectionMatrix * vec4( coord, 0.5, 1.0 );
	direction /= direction.w;
	direction = cameraWorld * direction - origin;

	// slide the origin along the ray until it sits at the near clip plane position
	origin.xyz += direction.xyz * near / dot( direction, lookDirection );

	rayOrigin = origin.xyz;
	rayDirection = direction.xyz;

}
`;var Kn=`

float dot2( vec3 v ) {

	return dot( v, v );

}

// https://www.shadertoy.com/view/ttfGWl
vec3 closestPointToTriangle( vec3 p, vec3 v0, vec3 v1, vec3 v2, out vec3 barycoord ) {

    vec3 v10 = v1 - v0;
    vec3 v21 = v2 - v1;
    vec3 v02 = v0 - v2;

	vec3 p0 = p - v0;
	vec3 p1 = p - v1;
	vec3 p2 = p - v2;

    vec3 nor = cross( v10, v02 );

    // method 2, in barycentric space
    vec3  q = cross( nor, p0 );
    float d = 1.0 / dot2( nor );
    float u = d * dot( q, v02 );
    float v = d * dot( q, v10 );
    float w = 1.0 - u - v;

	if( u < 0.0 ) {

		w = clamp( dot( p2, v02 ) / dot2( v02 ), 0.0, 1.0 );
		u = 0.0;
		v = 1.0 - w;

	} else if( v < 0.0 ) {

		u = clamp( dot( p0, v10 ) / dot2( v10 ), 0.0, 1.0 );
		v = 0.0;
		w = 1.0 - u;

	} else if( w < 0.0 ) {

		v = clamp( dot( p1, v21 ) / dot2( v21 ), 0.0, 1.0 );
		w = 0.0;
		u = 1.0-v;

	}

	barycoord = vec3( u, v, w );
    return u * v1 + v * v2 + w * v0;

}

float distanceToTriangles(
	// geometry info and triangle range
	sampler2D positionAttr, usampler2D indexAttr, uint offset, uint count,

	// point and cut off range
	vec3 point, float closestDistanceSquared,

	// outputs
	inout uvec4 faceIndices, inout vec3 faceNormal, inout vec3 barycoord, inout float side, inout vec3 outPoint
) {

	bool found = false;
	vec3 localBarycoord;
	for ( uint i = offset, l = offset + count; i < l; i ++ ) {

		uvec3 indices = uTexelFetch1D( indexAttr, i ).xyz;
		vec3 a = texelFetch1D( positionAttr, indices.x ).rgb;
		vec3 b = texelFetch1D( positionAttr, indices.y ).rgb;
		vec3 c = texelFetch1D( positionAttr, indices.z ).rgb;

		// get the closest point and barycoord
		vec3 closestPoint = closestPointToTriangle( point, a, b, c, localBarycoord );
		vec3 delta = point - closestPoint;
		float sqDist = dot2( delta );
		if ( sqDist < closestDistanceSquared ) {

			// set the output results
			closestDistanceSquared = sqDist;
			faceIndices = uvec4( indices.xyz, i );
			faceNormal = normalize( cross( a - b, b - c ) );
			barycoord = localBarycoord;
			outPoint = closestPoint;
			side = sign( dot( faceNormal, delta ) );

		}

	}

	return closestDistanceSquared;

}

float distanceSqToBounds( vec3 point, vec3 boundsMin, vec3 boundsMax ) {

	vec3 clampedPoint = clamp( point, boundsMin, boundsMax );
	vec3 delta = point - clampedPoint;
	return dot( delta, delta );

}

float distanceSqToBVHNodeBoundsPoint( vec3 point, sampler2D bvhBounds, uint currNodeIndex ) {

	uint cni2 = currNodeIndex * 2u;
	vec3 boundsMin = texelFetch1D( bvhBounds, cni2 ).xyz;
	vec3 boundsMax = texelFetch1D( bvhBounds, cni2 + 1u ).xyz;
	return distanceSqToBounds( point, boundsMin, boundsMax );

}

// use a macro to hide the fact that we need to expand the struct into separate fields
#define	bvhClosestPointToPoint(		bvh,		point, faceIndices, faceNormal, barycoord, side, outPoint	)	_bvhClosestPointToPoint(		bvh.position, bvh.index, bvh.bvhBounds, bvh.bvhContents,		point, faceIndices, faceNormal, barycoord, side, outPoint	)

float _bvhClosestPointToPoint(
	// bvh info
	sampler2D bvh_position, usampler2D bvh_index, sampler2D bvh_bvhBounds, usampler2D bvh_bvhContents,

	// point to check
	vec3 point,

	// output variables
	inout uvec4 faceIndices, inout vec3 faceNormal, inout vec3 barycoord,
	inout float side, inout vec3 outPoint
 ) {

	// stack needs to be twice as long as the deepest tree we expect because
	// we push both the left and right child onto the stack every traversal
	int ptr = 0;
	uint stack[ BVH_STACK_DEPTH ];
	stack[ 0 ] = 0u;

	float closestDistanceSquared = pow( 100000.0, 2.0 );
	bool found = false;
	while ( ptr > - 1 && ptr < BVH_STACK_DEPTH ) {

		uint currNodeIndex = stack[ ptr ];
		ptr --;

		// check if we intersect the current bounds
		float boundsHitDistance = distanceSqToBVHNodeBoundsPoint( point, bvh_bvhBounds, currNodeIndex );
		if ( boundsHitDistance > closestDistanceSquared ) {

			continue;

		}

		uvec2 boundsInfo = uTexelFetch1D( bvh_bvhContents, currNodeIndex ).xy;
		bool isLeaf = bool( boundsInfo.x & 0xffff0000u );
		if ( isLeaf ) {

			uint count = boundsInfo.x & 0x0000ffffu;
			uint offset = boundsInfo.y;
			closestDistanceSquared = distanceToTriangles(
				bvh_position, bvh_index, offset, count, point, closestDistanceSquared,

				// outputs
				faceIndices, faceNormal, barycoord, side, outPoint
			);

		} else {

			uint leftIndex = currNodeIndex + 1u;
			uint splitAxis = boundsInfo.x & 0x0000ffffu;
			uint rightIndex = boundsInfo.y;
			bool leftToRight = distanceSqToBVHNodeBoundsPoint( point, bvh_bvhBounds, leftIndex ) < distanceSqToBVHNodeBoundsPoint( point, bvh_bvhBounds, rightIndex );//rayDirection[ splitAxis ] >= 0.0;
			uint c1 = leftToRight ? leftIndex : rightIndex;
			uint c2 = leftToRight ? rightIndex : leftIndex;

			// set c2 in the stack so we traverse it later. We need to keep track of a pointer in
			// the stack while we traverse. The second pointer added is the one that will be
			// traversed first
			ptr ++;
			stack[ ptr ] = c2;
			ptr ++;
			stack[ ptr ] = c1;

		}

	}

	return sqrt( closestDistanceSquared );

}
`;var Ye=`

#ifndef TRI_INTERSECT_EPSILON
#define TRI_INTERSECT_EPSILON 1e-5
#endif

// Raycasting
bool intersectsBounds( vec3 rayOrigin, vec3 rayDirection, vec3 boundsMin, vec3 boundsMax, out float dist ) {

	// https://www.reddit.com/r/opengl/comments/8ntzz5/fast_glsl_ray_box_intersection/
	// https://tavianator.com/2011/ray_box.html
	vec3 invDir = 1.0 / rayDirection;

	// find intersection distances for each plane
	vec3 tMinPlane = invDir * ( boundsMin - rayOrigin );
	vec3 tMaxPlane = invDir * ( boundsMax - rayOrigin );

	// get the min and max distances from each intersection
	vec3 tMinHit = min( tMaxPlane, tMinPlane );
	vec3 tMaxHit = max( tMaxPlane, tMinPlane );

	// get the furthest hit distance
	vec2 t = max( tMinHit.xx, tMinHit.yz );
	float t0 = max( t.x, t.y );

	// get the minimum hit distance
	t = min( tMaxHit.xx, tMaxHit.yz );
	float t1 = min( t.x, t.y );

	// set distance to 0.0 if the ray starts inside the box
	dist = max( t0, 0.0 );

	return t1 >= dist;

}

bool intersectsTriangle(
	vec3 rayOrigin, vec3 rayDirection, vec3 a, vec3 b, vec3 c,
	out vec3 barycoord, out vec3 norm, out float dist, out float side
) {

	// https://stackoverflow.com/questions/42740765/intersection-between-line-and-triangle-in-3d
	vec3 edge1 = b - a;
	vec3 edge2 = c - a;
	norm = cross( edge1, edge2 );

	float det = - dot( rayDirection, norm );
	float invdet = 1.0 / det;

	vec3 AO = rayOrigin - a;
	vec3 DAO = cross( AO, rayDirection );

	vec4 uvt;
	uvt.x = dot( edge2, DAO ) * invdet;
	uvt.y = - dot( edge1, DAO ) * invdet;
	uvt.z = dot( AO, norm ) * invdet;
	uvt.w = 1.0 - uvt.x - uvt.y;

	// set the hit information
	barycoord = uvt.wxy; // arranged in A, B, C order
	dist = uvt.z;
	side = sign( det );
	norm = side * normalize( norm );

	// add an epsilon to avoid misses between triangles
	uvt += vec4( TRI_INTERSECT_EPSILON );

	return all( greaterThanEqual( uvt, vec4( 0.0 ) ) );

}

bool intersectTriangles(
	// geometry info and triangle range
	sampler2D positionAttr, usampler2D indexAttr, uint offset, uint count,

	// ray
	vec3 rayOrigin, vec3 rayDirection,

	// outputs
	inout float minDistance, inout uvec4 faceIndices, inout vec3 faceNormal, inout vec3 barycoord,
	inout float side, inout float dist
) {

	bool found = false;
	vec3 localBarycoord, localNormal;
	float localDist, localSide;
	for ( uint i = offset, l = offset + count; i < l; i ++ ) {

		uvec3 indices = uTexelFetch1D( indexAttr, i ).xyz;
		vec3 a = texelFetch1D( positionAttr, indices.x ).rgb;
		vec3 b = texelFetch1D( positionAttr, indices.y ).rgb;
		vec3 c = texelFetch1D( positionAttr, indices.z ).rgb;

		if (
			intersectsTriangle( rayOrigin, rayDirection, a, b, c, localBarycoord, localNormal, localDist, localSide )
			&& localDist < minDistance
		) {

			found = true;
			minDistance = localDist;

			faceIndices = uvec4( indices.xyz, i );
			faceNormal = localNormal;

			side = localSide;
			barycoord = localBarycoord;
			dist = localDist;

		}

	}

	return found;

}

bool intersectsBVHNodeBounds( vec3 rayOrigin, vec3 rayDirection, sampler2D bvhBounds, uint currNodeIndex, out float dist ) {

	uint cni2 = currNodeIndex * 2u;
	vec3 boundsMin = texelFetch1D( bvhBounds, cni2 ).xyz;
	vec3 boundsMax = texelFetch1D( bvhBounds, cni2 + 1u ).xyz;
	return intersectsBounds( rayOrigin, rayDirection, boundsMin, boundsMax, dist );

}

// use a macro to hide the fact that we need to expand the struct into separate fields
#define	bvhIntersectFirstHit(		bvh,		rayOrigin, rayDirection, faceIndices, faceNormal, barycoord, side, dist	)	_bvhIntersectFirstHit(		bvh.position, bvh.index, bvh.bvhBounds, bvh.bvhContents,		rayOrigin, rayDirection, faceIndices, faceNormal, barycoord, side, dist	)

bool _bvhIntersectFirstHit(
	// bvh info
	sampler2D bvh_position, usampler2D bvh_index, sampler2D bvh_bvhBounds, usampler2D bvh_bvhContents,

	// ray
	vec3 rayOrigin, vec3 rayDirection,

	// output variables split into separate variables due to output precision
	inout uvec4 faceIndices, inout vec3 faceNormal, inout vec3 barycoord,
	inout float side, inout float dist
) {

	// stack needs to be twice as long as the deepest tree we expect because
	// we push both the left and right child onto the stack every traversal
	int ptr = 0;
	uint stack[ BVH_STACK_DEPTH ];
	stack[ 0 ] = 0u;

	float triangleDistance = INFINITY;
	bool found = false;
	while ( ptr > - 1 && ptr < BVH_STACK_DEPTH ) {

		uint currNodeIndex = stack[ ptr ];
		ptr --;

		// check if we intersect the current bounds
		float boundsHitDistance;
		if (
			! intersectsBVHNodeBounds( rayOrigin, rayDirection, bvh_bvhBounds, currNodeIndex, boundsHitDistance )
			|| boundsHitDistance > triangleDistance
		) {

			continue;

		}

		uvec2 boundsInfo = uTexelFetch1D( bvh_bvhContents, currNodeIndex ).xy;
		bool isLeaf = bool( boundsInfo.x & 0xffff0000u );

		if ( isLeaf ) {

			uint count = boundsInfo.x & 0x0000ffffu;
			uint offset = boundsInfo.y;

			found = intersectTriangles(
				bvh_position, bvh_index, offset, count,
				rayOrigin, rayDirection, triangleDistance,
				faceIndices, faceNormal, barycoord, side, dist
			) || found;

		} else {

			uint leftIndex = currNodeIndex + 1u;
			uint splitAxis = boundsInfo.x & 0x0000ffffu;
			uint rightIndex = boundsInfo.y;

			bool leftToRight = rayDirection[ splitAxis ] >= 0.0;
			uint c1 = leftToRight ? leftIndex : rightIndex;
			uint c2 = leftToRight ? rightIndex : leftIndex;

			// set c2 in the stack so we traverse it later. We need to keep track of a pointer in
			// the stack while we traverse. The second pointer added is the one that will be
			// traversed first
			ptr ++;
			stack[ ptr ] = c2;

			ptr ++;
			stack[ ptr ] = c1;

		}

	}

	return found;

}
`;var Zn=`
struct BVH {

	usampler2D index;
	sampler2D position;

	sampler2D bvhBounds;
	usampler2D bvhContents;

};
`;var Bc=`
	${Xe}
	${Ye}
`;export{de as BVHShaderGLSL,zt as FloatVertexAttributeTexture,vt as MeshBVH,Ge as MeshBVHUniformStruct,me as SAH,Ki as acceleratedRaycast,Ji as computeBoundsTree,Qi as disposeBoundsTree};
