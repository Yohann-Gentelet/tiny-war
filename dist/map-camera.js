export function cameraPose(elevation) {
  return {elevation,yaw:0,zoom:1,centerX:0,centerY:0,panMargin:0};
}

export const villageCameraDefault=Object.freeze({
  ...cameraPose(32*Math.PI/180),
  yaw:1.59*Math.PI/180,centerX:.02391,centerY:-.15920
});

export function limitCameraPan(pose,minX=0,minY=0) {
  const margin=Math.max(pose.panMargin,1-1/pose.zoom);
  const x=Math.max(margin,minX), y=Math.max(margin,minY);
  pose.centerX=Math.max(-x,Math.min(x,pose.centerX));
  pose.centerY=Math.max(-y,Math.min(y,pose.centerY));
}

export function zoomCamera(pose,level,anchor) {
  if (anchor) {
    const shift=1/pose.zoom-1/level;
    pose.centerX+=anchor.x*shift;
    pose.centerY+=anchor.y*shift;
  }
  if (level===1) pose.panMargin=0;
  pose.zoom=level;
}

export function panCamera(pose,deltaX,deltaY,freePan) {
  if (freePan) pose.panMargin=1;
  pose.centerX-=2*deltaX/pose.zoom;
  pose.centerY+=2*deltaY/pose.zoom;
}

export function rotateCamera(pose,delta,nextElevation,aspect,frameX,frameY) {
  // Keep the ground under the screen center as the orbit pivot, including the village framing.
  const x=(pose.centerX+frameX)*aspect;
  const z=-(pose.centerY+frameY)/Math.sin(pose.elevation);
  const sine=Math.sin(delta), cosine=Math.cos(delta);
  pose.centerX=(x*cosine-z*sine)/aspect-frameX;
  pose.centerY=-(x*sine+z*cosine)*Math.sin(nextElevation)-frameY;
  pose.elevation=nextElevation;
  pose.yaw+=delta;
}
