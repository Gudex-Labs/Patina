// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

export function stencilTransform(stencil,width,height) {
  const fit=Math.min(width,height)*stencil.scale/Math.max(stencil.width,stencil.height);
  return {x:width*(.5+stencil.offsetX),y:height*(.5+stencil.offsetY),
    w:stencil.width*fit,h:stencil.height*fit,angle:stencil.rotation*Math.PI/180};
}

export function stencilAlpha(stencil,width,height) {
  if(!stencil?.pixels?.length) return null;
  const {x,y,w,h,angle}=stencilTransform(stencil,width,height);
  const cosine=Math.cos(angle),sine=Math.sin(angle);
  return (px,py)=>{
    const dx=px-x,dy=py-y;
    const u=.5+(cosine*dx+sine*dy)/w,v=.5+(-sine*dx+cosine*dy)/h;
    if(u<0||u>=1||v<0||v>=1) return 0;
    return stencil.pixels[Math.floor(v*stencil.height)*stencil.width+Math.floor(u*stencil.width)]/255;
  };
}
