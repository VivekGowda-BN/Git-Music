import {useEffect,useRef,useState} from 'react';
import {Pause,Play,Volume1,Volume2,VolumeX,X} from 'lucide-react';
import {clock} from './audio';

// A single transport for one take or several layered takes. The first element is
// the clock; seek, play and pause are mirrored to every layer so they stay aligned.
export default function Player({tracks,label,onClose}){
  const [playing,setPlaying]=useState(false);
  const [time,setTime]=useState(0);
  const [duration,setDuration]=useState(0);
  const [volume,setVolume]=useState(1);
  const [muted,setMuted]=useState(false);
  const audio=useRef([]);
  const level=muted?0:volume;
  useEffect(()=>{
    const elements=tracks.map(track=>{
      const element=new Audio(track.url);
      element.preload='auto';
      return element;
    });
    audio.current=elements;
    const master=elements[0];
    if(!master)return;
    const scale=1/Math.sqrt(elements.length);
    elements.forEach(element=>{element.volume=scale;});
    const read=()=>{
      setTime(master.currentTime||0);
      setDuration(Number.isFinite(master.duration)&&master.duration>0?master.duration:0);
    };
    const finish=()=>{read();setPlaying(false);};
    master.addEventListener('timeupdate',read);
    master.addEventListener('loadedmetadata',read);
    master.addEventListener('durationchange',read);
    master.addEventListener('ended',finish);
    let active=true;
    Promise.all(elements.map(element=>element.play()))
      .then(()=>{if(active)setPlaying(true);})
      .catch(()=>{if(active)setPlaying(false);});
    return ()=>{
      active=false;
      elements.forEach(element=>{element.pause();element.removeAttribute('src');element.load();});
      audio.current=[];
    };
  },[tracks]);
  useEffect(()=>{
    const scale=1/Math.sqrt(audio.current.length||1);
    audio.current.forEach(element=>{element.muted=muted;element.volume=volume*scale;});
  },[muted,volume]);
  async function toggle(){
    const elements=audio.current;
    if(!elements.length)return;
    if(playing){
      elements.forEach(element=>element.pause());
      setPlaying(false);
      return;
    }
    elements.forEach(element=>{
      if(element.ended||(element.duration&&element.currentTime>=element.duration))element.currentTime=0;
    });
    try{await Promise.all(elements.map(element=>element.play()));setPlaying(true);}
    catch{setPlaying(false);}
  }
  function seek(event){
    const next=Number(event.target.value);
    audio.current.forEach(element=>{element.currentTime=next;});
    setTime(next);
  }
  const progress=duration?Math.min(100,(time/duration)*100):0;
  return <div className="take-player" role="group" aria-label={`Playback: ${label}`}>
    <button type="button" className="player-play" onClick={toggle} aria-label={playing?'Pause playback':'Resume playback'} title={playing?'Pause':'Play'}>{playing?<Pause size={16} fill="currentColor"/>:<Play size={17} fill="currentColor"/>}</button>
    <div className="player-main">
      <div className="player-line"><strong>{label}</strong><span className="player-time">{clock(time)} / {clock(duration)}</span></div>
      <input className="player-seek" type="range" min="0" max={duration||0} step="0.01" value={Math.min(time,duration||0)} disabled={!duration} onChange={seek} aria-label="Seek" style={{'--played':`${progress}%`}}/>
    </div>
    <div className="player-volume" style={{'--vol':`${level*100}%`}}>
      <button type="button" aria-label={muted?'Unmute playback':'Mute playback'} title={muted?'Unmute':'Mute'} aria-pressed={muted} onClick={()=>{if(muted){setMuted(false);if(volume===0)setVolume(1);}else setMuted(true);}}>{level===0?<VolumeX size={17}/>:level<.5?<Volume1 size={17}/>:<Volume2 size={17}/>}</button>
      <input className="player-volume-slider" type="range" min="0" max="1" step="0.01" value={level} aria-label="Volume" onChange={event=>{const next=Number(event.target.value);setVolume(next);setMuted(next===0);}}/>
    </div>
    <button type="button" className="player-close" onClick={onClose} aria-label="Stop playback" title="Stop"><X size={17}/></button>
  </div>;
}
