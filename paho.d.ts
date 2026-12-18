declare module "paho-mqtt" {
  interface Client {
    connect(opts:object):void;
    disconnect():void;
    subscribe(topic:string,opts:object):void;
    send(topic:string,data:ArrayBuffer,qos:number,retained:boolean):void;
    onConnectionLost:()=>void;
    onMessageArrived:(message:{payloadBytes:Uint8Array;retained:boolean})=>void;
  }
  const Paho:{Client:new(uri:string,id:string)=>Client};
  export default Paho;
}