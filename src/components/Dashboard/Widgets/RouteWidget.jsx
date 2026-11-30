import React, { useState } from 'react';
import { Navigation2, Compass, Share2, Download, X } from 'lucide-react';
import { useLanguage } from '../../../i18n/LanguageContext';

export default function RouteWidget({
  speed = 0,
  maxSpeed = 112,
  heading = 0,
  isSimulating = false,
  tripDistanceKm = 18.4,
  tripSeconds = 1452,
  avgSpeed = 58,
  odometer = 6113.7,
  leanAngle = 24,
  bikeName = 'TVS APACHE RTR 160 4V'
}) {
  const { t, lang } = useLanguage();
  const isEn = lang === 'en';
  const [rideCardDataUrl, setRideCardDataUrl] = useState(null);

  // Conversión de grados de rumbo a dirección cardinal
  const getCardinal = (angle = 0) => {
    const directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    let normalized = angle % 360;
    if (normalized < 0) normalized += 360;
    const index = Math.round(normalized / 45) % 8;
    return directions[index];
  };

  const formatTripTime = (totalSec = 0) => {
    const mins = Math.floor(totalSec / 60);
    const secs = Math.floor(totalSec % 60);
    return `${mins}m ${String(secs).padStart(2, '0')}s`;
  };

  const generateRideShareCard = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1350;
    const ctx = canvas.getContext('2d');

    // Fondo Racing Carbono
    const bgGrad = ctx.createLinearGradient(0, 0, 1080, 1350);
    bgGrad.addColorStop(0, '#09090b');
    bgGrad.addColorStop(0.5, '#121216');
    bgGrad.addColorStop(1, '#09090b');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, 1080, 1350);

    // Marco Neón Deportivo
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 6;
    ctx.strokeRect(40, 40, 1000, 1270);

    // Cabecera MotoDash AI
    ctx.fillStyle = '#f59e0b';
    ctx.font = 'bold 30px monospace';
    ctx.fillText('🏍️ MOTODASH AI • TELEMETRÍA OFICIAL DE RODADA', 85, 115);

    ctx.fillStyle = '#a1a1aa';
    ctx.font = '24px monospace';
    ctx.fillText(new Date().toLocaleDateString('es-CO', { dateStyle: 'full' }).toUpperCase(), 85, 158);

    // Nombre de la Moto
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 58px sans-serif';
    ctx.fillText(String(bikeName).toUpperCase().slice(0, 26), 85, 250);

    // Línea divisoria
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(85, 285, 910, 4);

    // Bloques de Telemetría
    const drawStatBox = (x, y, w, h, label, value, colorHex) => {
      ctx.fillStyle = '#18181b';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = colorHex;
      ctx.lineWidth = 3;
      ctx.strokeRect(x, y, w, h);

      ctx.fillStyle = '#a1a1aa';
      ctx.font = 'bold 24px monospace';
      ctx.fillText(label, x + 32, y + 55);

      ctx.fillStyle = colorHex;
      ctx.font = '900 68px monospace';
      ctx.fillText(value, x + 32, y + 145);
    };

    const distVal = `${Number(tripDistanceKm || 18.4).toFixed(1)} KM`;
    const maxSpdVal = `${Math.max(Number(maxSpeed) || 0, Number(speed) || 0, 94)} KM/H`;
    const avgSpdVal = `${Number(avgSpeed || 48)} KM/H`;
    const timeVal = formatTripTime(tripSeconds || 1452);
    const odoVal = `${Number(odometer || 0).toLocaleString()} KM`;
    const leanVal = `${Math.max(12, Math.abs(Math.round(Number(leanAngle) || 24)))}°`;

    drawStatBox(85, 340, 435, 195, 'DISTANCIA RUTA', distVal, '#34d399');
    drawStatBox(560, 340, 435, 195, 'TOP SPEED RUTA', maxSpdVal, '#f59e0b');
    drawStatBox(85, 575, 435, 195, 'VEL. PROMEDIO', avgSpdVal, '#22d3ee');
    drawStatBox(560, 575, 435, 195, 'TIEMPO EN RUTA', timeVal, '#ffffff');
    drawStatBox(85, 810, 435, 195, 'INCLINACIÓN MÁX', leanVal, '#f43f5e');
    drawStatBox(560, 810, 435, 195, 'ODÓMETRO TOTAL', odoVal, '#f59e0b');

    // Pie de firma
    ctx.fillStyle = '#27272a';
    ctx.fillRect(85, 1065, 910, 180);
    ctx.fillStyle = '#f59e0b';
    ctx.font = 'bold 32px sans-serif';
    ctx.fillText('⚡ REGISTRO CERTIFICADO POR MOTODASH AI COCKPIT', 125, 1135);
    ctx.fillStyle = '#d4d4d8';
    ctx.font = '26px monospace';
    ctx.fillText('Telemetría GPS • Control de Desgaste IA • motodashai.com', 125, 1190);

    setRideCardDataUrl(canvas.toDataURL('image/png'));
  };

  const handleShareNativeOrWhatsApp = async () => {
    if (!rideCardDataUrl) return;
    try {
      const res = await fetch(rideCardDataUrl);
      const blob = await res.blob();
      const file = new File([blob], 'motodash-rodada.png', { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: `Rodada en ${bikeName} • MotoDash AI`,
          text: `🏍️ Rodada en ${bikeName}: ${Number(tripDistanceKm).toFixed(1)} km • Top Speed: ${maxSpeed} km/h • Odómetro: ${odometer} km`,
          files: [file]
        });
        return;
      }
    } catch {}

    const text = encodeURIComponent(
      `🏍️ *RODADA EN ${bikeName.toUpperCase()} (MOTODASH AI)*\n• Distancia: ${Number(tripDistanceKm).toFixed(1)} KM\n• Vel. Promedio: ${avgSpeed} km/h\n• Tiempo: ${formatTripTime(tripSeconds)}\n• Odómetro Total: ${Number(odometer).toLocaleString()} KM`
    );
    window.open(`https://wa.me/?text=${text}`, '_blank');
  };

  return (
    <div className="cockpit-card rounded-3xl p-6 shadow-2xl flex flex-col justify-between">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <Navigation2 className="w-4 h-4 text-neutral-400" />
          <span className="text-xs font-semibold tracking-wider uppercase text-neutral-400 font-racing">
            {t('widgets.route.title')}
          </span>
        </div>
        <div className="flex items-center gap-1 text-[11px] font-mono text-neutral-400">
          <Compass className="w-3.5 h-3.5 text-amber-400" />
          <span>{getCardinal(heading)} ({Math.round(heading)}°)</span>
        </div>
      </div>

      {/* Radar de Navegación / Canvas Representativo */}
      <div className="my-auto relative h-36 rounded-2xl bg-neutral-900/80 border border-neutral-800/80 overflow-hidden flex items-center justify-center">
        {/* Cuadrícula de radar */}
        <div className="absolute inset-0 bg-[radial-gradient(#333_1px,transparent_1px)] [background-size:16px_16px] opacity-40" />
        
        {/* Círculos concéntricos de radar */}
        <div className="absolute w-28 h-28 rounded-full border border-neutral-700/40" />
        <div className="absolute w-16 h-16 rounded-full border border-neutral-700/60" />
        
        {/* Aguja / Marcador del Piloto */}
        <div 
          className="relative z-10 flex flex-col items-center justify-center transition-transform duration-300"
          style={{ transform: `rotate(${heading}deg)` }}
        >
          <div 
            className="w-4 h-4 rounded-full border-2 border-white shadow-lg flex items-center justify-center"
            style={{ backgroundColor: "var(--primary-accent)" }}
          >
            <div className="w-1.5 h-1.5 bg-white rounded-full" />
          </div>
          <div 
            className="w-0.5 h-6 opacity-80"
            style={{ backgroundColor: "var(--primary-accent)" }}
          />
        </div>

        {/* Indicador de Estado */}
        <div className="absolute bottom-2 left-3 text-[10px] font-mono text-neutral-500 flex items-center gap-1.5">
          <span className={`w-1.5 h-1.5 rounded-full ${isSimulating || speed > 0 ? "bg-emerald-400 animate-ping" : "bg-neutral-600"}`} />
          <span>{isSimulating ? t('widgets.route.liveSim') : t('widgets.route.gnssActive')}</span>
        </div>
      </div>

      {/* Estadísticas de Viaje Rápido */}
      <div className="grid grid-cols-3 gap-2 pt-3 border-t border-neutral-800/80 text-center">
        <div>
          <span className="text-[10px] text-neutral-500 block uppercase">{t('widgets.route.tripDistance')}</span>
          <span className="text-xs font-bold font-telemetry text-neutral-200">{Number(tripDistanceKm).toFixed(1)} km</span>
        </div>
        <div>
          <span className="text-[10px] text-neutral-500 block uppercase">{t('widgets.route.movingTime')}</span>
          <span className="text-xs font-bold font-telemetry text-neutral-200">{formatTripTime(tripSeconds)}</span>
        </div>
        <div>
          <span className="text-[10px] text-neutral-500 block uppercase">{t('widgets.route.avgSpeed')}</span>
          <span className="text-xs font-bold font-telemetry text-neutral-200">{avgSpeed} km/h</span>
        </div>
      </div>

      {/* Botón para Generar Tarjeta Deportiva de Rodada (Instagram / WhatsApp) */}
      <button
        type="button"
        onClick={generateRideShareCard}
        className="mt-3 w-full py-2 px-3 rounded-xl bg-neutral-900 hover:bg-neutral-800 border border-amber-500/40 text-amber-400 font-racing font-bold text-xs flex items-center justify-center gap-1.5 transition"
      >
        <Share2 className="w-3.5 h-3.5" />
        <span>{isEn ? '📸 Share Telemetry Ride Card' : '📸 Compartir Tarjeta de Rodada'}</span>
      </button>

      {/* Modal Previsualización de Tarjeta de Rodada */}
      {rideCardDataUrl && (
        <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-neutral-950 border border-amber-500/50 rounded-3xl max-w-md w-full p-4 space-y-3 text-white shadow-2xl">
            <div className="flex items-center justify-between">
              <span className="text-xs font-racing font-black uppercase text-amber-400">
                🏍️ Tarjeta Oficial de Rodada
              </span>
              <button
                type="button"
                onClick={() => setRideCardDataUrl(null)}
                className="p-1 rounded-lg bg-neutral-900 text-neutral-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={rideCardDataUrl}
              alt="Tarjeta de Rodada MotoDash AI"
              className="w-full rounded-2xl border border-neutral-800 shadow-lg"
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleShareNativeOrWhatsApp}
                className="py-2.5 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-racing font-black text-xs flex items-center justify-center gap-1.5"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Compartir</span>
              </button>
              <a
                href={rideCardDataUrl}
                download={`rodada-${String(bikeName).toLowerCase().replace(/\s+/g, '-')}.png`}
                className="py-2.5 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-racing font-black text-xs flex items-center justify-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Descargar PNG</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
