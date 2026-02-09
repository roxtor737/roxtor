
import React, { useState, useEffect, useRef } from 'react';
import { GoogleGenAI, Modality, GenerateContentResponse } from '@google/genai';
import { Product, Order, WorkshopGroup, PaymentMethod, AssistantTone, AppSettings } from '../types';
import { Mic, MicOff, Send, Loader2, Bot, User, Copy, MessageCircle, Sparkles, Volume2, Share2, Phone, Zap } from 'lucide-react';

// Decodificador de audio para el TTS de Gemini
function decode(base64: string) {
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

async function decodeAudioData(
  data: Uint8Array,
  ctx: AudioContext,
  sampleRate: number,
  numChannels: number,
): Promise<AudioBuffer> {
  const dataInt16 = new Int16Array(data.buffer);
  const frameCount = dataInt16.length / numChannels;
  const buffer = ctx.createBuffer(numChannels, frameCount, sampleRate);
  for (let channel = 0; channel < numChannels; channel++) {
    const channelData = buffer.getChannelData(channel);
    for (let i = 0; i < frameCount; i++) {
      channelData[i] = dataInt16[i * numChannels + channel] / 32768.0;
    }
  }
  return buffer;
}

interface Message {
  user?: string;
  ai?: string;
  audioData?: string;
  type: 'voice' | 'text' | 'wa_reply';
}

interface Props {
  products: Product[];
  orders: Order[];
  groups: WorkshopGroup[];
  paymentMethods: PaymentMethod[];
  settings: AppSettings;
  onOrderCreated: (order: Order) => void;
}

const VoiceAssistant: React.FC<Props> = ({ products, orders, groups, paymentMethods, settings }) => {
  const [tone, setTone] = useState<AssistantTone>('cercano');
  const [textInput, setTextInput] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [isPlaying, setIsPlaying] = useState<number | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);

  // Inicializar AudioContext con gesto del usuario (Requerido por móviles)
  const initAudio = () => {
    if (!audioContextRef.current) {
      audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
    } else if (audioContextRef.current.state === 'suspended') {
      audioContextRef.current.resume();
    }
  };

  const getSystemInstruction = () => {
    const catalogStr = products.map(p => `- ${p.name}: $${p.price} (${p.fabricType})`).join('\n');
    return `
      ERES EL ASISTENTE DE VOZ DE INVERSIONES ROXTOR.
      TU OBJETIVO: Redactar respuestas breves, claras y profesionales para ser enviadas como NOTA DE VOZ por WhatsApp.
      TONO: ${tone === 'cercano' ? 'Amigable, cercano, usa emojis casuales' : 'Corporativo, ejecutivo, directo'}.
      
      INFORMACIÓN DE VENTAS ROXTOR:
      - WhatsApp Ventas 1: +58 424 9635252
      - WhatsApp Ventas 2: +58 424 9639921
      
      CATÁLOGO ACTUAL:
      ${catalogStr}
      
      INSTRUCCIONES:
      1. Si preguntan precios, sé preciso.
      2. Siempre ofrece contacto directo si es una duda compleja.
      3. Mantén la respuesta por debajo de 40 palabras para que la nota de voz sea corta.
      4. Mensaje de ausencia si es personal: "${settings.absenceMessage}".
    `;
  };

  const generateVoiceAndReply = async (input: string) => {
    if (!input.trim()) return;
    initAudio(); // Asegurar audio en móvil
    setIsProcessing(true);
    setMessages(prev => [...prev, { user: input, type: 'text' }]);
    
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      
      // 1. Generar texto de la respuesta
      const textResponse = await ai.models.generateContent({
        model: 'gemini-3-flash-preview',
        contents: input,
        config: { systemInstruction: getSystemInstruction() }
      });
      const replyText = textResponse.text || "Lo siento, no pude procesar la respuesta.";

      // 2. Generar Audio (TTS) para el "Tono de Voz"
      const voiceName = tone === 'cercano' ? 'Kore' : 'Zephyr';
      const audioResponse = await ai.models.generateContent({
        model: "gemini-2.5-flash-preview-tts",
        contents: [{ parts: [{ text: replyText }] }],
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName } }
          }
        }
      });

      const audioBase64 = audioResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      
      setMessages(prev => [...prev, { ai: replyText, audioData: audioBase64, type: 'wa_reply' }]);
      
      // Reproducción automática en móvil si es posible
      if (audioBase64) {
        setTimeout(() => playAudio(audioBase64, messages.length + 1), 500);
      }
    } catch (error) {
      console.error(error);
      setMessages(prev => [...prev, { ai: "Error al generar la respuesta de voz. Verifica tu conexión.", type: 'text' }]);
    } finally {
      setIsProcessing(false);
      setTextInput('');
    }
  };

  const playAudio = async (base64: string, index: number) => {
    initAudio();
    if (isPlaying !== null) return;
    try {
      setIsPlaying(index);
      const ctx = audioContextRef.current!;
      const buffer = await decodeAudioData(decode(base64), ctx, 24000, 1);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.onended = () => setIsPlaying(null);
      source.start();
    } catch (e) {
      console.error("Playback error", e);
      setIsPlaying(null);
    }
  };

  const openWhatsApp = (text: string) => {
    // Usar el esquema nativo para WhatsApp en móviles
    const url = `whatsapp://send?text=${encodeURIComponent(text)}`;
    window.location.href = url;
    // Si no tiene WSP instalado, fallback a web
    setTimeout(() => {
        window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
    }, 500);
  };

  return (
    <div className="flex flex-col h-[calc(100vh-12rem)] md:h-[600px] gap-4 max-w-2xl mx-auto" onClick={initAudio}>
      <div className="bg-white p-4 rounded-[32px] border shadow-sm space-y-3">
        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-2">Selecciona Tono de Voz</label>
        <div className="flex bg-slate-100 p-1 rounded-2xl w-full">
          <button onClick={() => { initAudio(); setTone('cercano'); }} className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-xl text-xs font-black transition-all ${tone === 'cercano' ? 'bg-white text-emerald-600 shadow-sm' : 'text-slate-400'}`}>
            <Sparkles size={14} /> CERCANO
          </button>
          <button onClick={() => { initAudio(); setTone('profesional'); }} className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-xl text-xs font-black transition-all ${tone === 'profesional' ? 'bg-white text-blue-900 shadow-sm' : 'text-slate-400'}`}>
            <User size={14} /> PROFESIONAL
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto space-y-4 px-2 pb-4 scroll-smooth">
        {messages.length === 0 && (
          <div className="h-full flex flex-col items-center justify-center text-center p-10 space-y-4 opacity-40">
            <div className="p-6 bg-emerald-50 rounded-full text-emerald-600"><Bot size={48} /></div>
            <p className="text-xs font-bold text-slate-500 uppercase tracking-widest leading-relaxed">Asistente Roxtor<br/>Toca para empezar</p>
          </div>
        )}
        
        {messages.map((m, i) => (
          <div key={i} className={`flex flex-col gap-2 animate-in fade-in slide-in-from-bottom-2 duration-300 ${m.user ? 'items-end' : 'items-start'}`}>
            {m.user && (
              <div className="bg-slate-800 text-white px-5 py-3 rounded-[24px] rounded-tr-none text-sm font-medium max-w-[85%] shadow-sm">
                {m.user}
              </div>
            )}
            {m.ai && (
              <div className="bg-white border border-slate-100 p-5 rounded-[28px] rounded-tl-none shadow-sm max-w-[85%] space-y-4">
                <p className="text-sm text-slate-700 leading-relaxed font-medium italic">"{m.ai}"</p>
                <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-50">
                  {m.audioData && (
                    <button 
                      onClick={() => playAudio(m.audioData!, i)}
                      disabled={isPlaying !== null}
                      className={`flex items-center gap-2 px-4 py-2 rounded-xl text-[10px] font-black uppercase transition-all ${isPlaying === i ? 'bg-red-50 text-red-600' : 'bg-blue-50 text-blue-700 hover:bg-blue-100'}`}
                    >
                      {isPlaying === i ? <Loader2 className="animate-spin" size={14}/> : <Volume2 size={14}/>}
                      <span>{isPlaying === i ? 'Escuchando' : 'Escuchar'}</span>
                    </button>
                  )}
                  <button onClick={() => openWhatsApp(m.ai!)} className="flex items-center gap-2 px-4 py-2 bg-emerald-600 text-white rounded-xl text-[10px] font-black uppercase shadow-lg active:scale-95 transition-all">
                    <MessageCircle size={14}/> Responder WSP
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}
        {isProcessing && <div className="flex justify-start px-4"><Loader2 className="animate-spin text-emerald-500" size={24}/></div>}
      </div>

      <div className="bg-white p-2 rounded-[32px] border shadow-lg flex items-center gap-2 border-slate-200">
        <input 
          type="text" 
          placeholder="Escribe la consulta del cliente..." 
          className="flex-1 bg-transparent border-none px-4 py-3 text-sm font-medium outline-none focus:ring-0"
          value={textInput}
          onChange={(e) => setTextInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && generateVoiceAndReply(textInput)}
          onFocus={initAudio}
        />
        <button 
          onClick={() => generateVoiceAndReply(textInput)}
          disabled={!textInput.trim() || isProcessing}
          className="w-12 h-12 bg-emerald-600 text-white rounded-full flex items-center justify-center shadow-lg active:scale-90 transition-all disabled:bg-slate-200"
        >
          {isProcessing ? <Loader2 className="animate-spin" size={20}/> : <Send size={20}/>}
        </button>
      </div>
      
      <div className="flex justify-center gap-6 py-2">
        <button className="flex items-center gap-2 text-[10px] font-black text-slate-400 uppercase"><Phone size={12}/> 0286-9343503</button>
        <button className="flex items-center gap-2 text-[10px] font-black text-slate-400 uppercase"><Zap size={12} className="text-yellow-500"/> Roxtor PZO</button>
      </div>
    </div>
  );
};

export default VoiceAssistant;
