import { chairPosition, deskPoint, room, sharedAgentDesk, sharedTable, sharedTableSeats } from './office-layout.mjs';

// Match the orthographic camera used for the room, sprites, and HTML controls.
export const cameraBasis = {
  sin: Math.sin(.436), cos: Math.cos(.436),
  rise: Math.sin(.591), vertical: Math.cos(.591),
};
export function project(x, y, z) {
  const { sin, cos, rise, vertical } = cameraBasis;
  return [x * cos - z * sin, (x * sin + z * cos) * rise - y * vertical];
}

const near = -.19, farX = room.width+.19, farZ = room.depth+.19;
export const roomBounds = {
  left:project(near,0,farZ)[0], right:project(farX,0,near)[0],
  top:-project(near,room.height+.13,near)[1], bottom:-project(farX,-.32,farZ)[1],
};
const {left,right,top,bottom} = roomBounds;

export function officeFrame(width, height) {
  const scale = Math.min(width / ((right-left)*1.044), height / ((top-bottom)*1.066));
  return { scale, ox:(width-(left+right)*scale)/2, oy:(height+(top+bottom-.044)*scale)/2 };
}

function surface(ctx, desk, y, across, forward, width, depth, color) {
  ctx.beginPath();
  for (const [side, end] of [[0,0],[width,0],[width,depth],[0,depth]]) {
    const point = deskPoint(desk, across + side, forward + end);
    ctx.lineTo(...project(point.x, y, point.z));
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function taskFiles(ctx, desk, y, across, forward, count) {
  for (let index=0; index<Math.min(count,4); index++) {
    const h = y + index * .038;
    surface(ctx, desk, h, across, forward, .31, .24, '#a46d3f');
    surface(ctx, desk, h+.026, across, forward, .31, .24, '#f0d7a0');
    surface(ctx, desk, h+.027, across+.03, forward+.04, .22, .15, '#fff2d5');
  }
}

export function paintOffice(ctx, frame, studio, desks, avatar, preset, waitingFiles, setupOffice, animationTime, tableSeats) {
  ctx.save();
  ctx.translate(frame.ox,frame.oy);
  ctx.scale(frame.scale,frame.scale);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(studio.room(preset,setupOffice),left,-top,right-left,top-bottom);
  if (!setupOffice) {
    taskFiles(ctx,{...sharedTable,yaw:0},sharedTable.height,-.6,.13,waitingFiles);
    for (const worker of tableSeats) {
      if (desks.some(desk => desk.tableSeat && desk.member.id === worker.memberId)) continue;
      const seat = sharedTableSeats[worker.seat-1];
      if (worker.kind === 'agent') {
        studio.station(ctx, project(seat.x,.48,seat.z), seat.yaw, .84);
      } else {
        const guest = {...seat, shared:true, member:{role:'employee'}};
        studio.draw(ctx,guest,project(seat.x,0,seat.z),worker.seat,false);
      }
    }
    for (const desk of desks) {
      if (desk.kind === 'station') {
        const y = sharedAgentDesk.height+.004;
        studio.station(ctx,project(desk.x,y,desk.z),desk.yaw,desk.scale);
        if (desk.job?.status==='running' && animationTime) {
          const [x,z] = project(desk.x, y+.781*desk.scale, desk.z);
          ctx.fillStyle = Math.floor(animationTime/400)%2 ? '#9bffe5' : '#4d9f8f';
          ctx.beginPath();
          ctx.ellipse(x,z,.04*desk.scale,.02*desk.scale,0,0,Math.PI*2);
          ctx.fill();
        }
        continue;
      }
      const seat = chairPosition(desk);
      if (desk.member && !desk.away) avatar(ctx,desk,project(seat.x,0,seat.z));
      if (desk.shared) continue;
      if (desk.projectColor) surface(ctx,desk,.809,-.736,-.04,.204,.126,desk.projectColor);
      taskFiles(ctx,desk,.775,desk.kind==='owner' ? -.62 : .46,.08,desk.workingFiles);
    }
  }
  ctx.restore();
}
