import type { ThemeName } from './store'

export function RoomArt({ theme }: { theme: ThemeName }) {
  if (theme === 'tokyo') return null
  const night = theme === 'midnight'
  return (
    <svg className="art" viewBox="0 0 1448 1086" role="img" aria-label={night ? '午夜收藏室' : '暮色藏书阁'}>
      <rect width="1448" height="1086" fill={night ? '#1C2027' : '#E7D3B0'} />
      <rect x="0" y="760" width="1448" height="326" fill={night ? '#2A211C' : '#8C6239'} />
      <g>
        <rect x="46" y="141" width="652" height="489" fill={night ? '#3A2A22' : '#5C3B24'} />
        <rect x="78" y="300" width="590" height="14" fill={night ? '#6A4A32' : '#C08958'} />
        <rect x="78" y="470" width="590" height="14" fill={night ? '#6A4A32' : '#C08958'} />
        {night ? <rect x="78" y="180" width="80" height="8" fill="#F2B86B" opacity="0.35" /> : <path d="M70 150 H680 V210 Q400 280 70 210 Z" fill="#E8C99A" />}
      </g>
      {night ? (
        <g>
          <rect x="927" y="60" width="456" height="520" fill="#101820" />
          {Array.from({ length: 18 }, (_, index) => <line key={index} x1={950 + (index % 6) * 60} y1={80 + index * 12} x2={980 + (index % 6) * 60} y2={120 + index * 12} stroke="#8FA4B8" strokeWidth="2" />)}
          <rect x="1080" y="360" width="90" height="140" fill="#F2B86B" opacity="0.75" />
        </g>
      ) : (
        <g>
          <path d="M940 70 H1360 V520 H940 Z" fill="#F3E6C9" />
          <path d="M980 150 Q1150 40 1320 150 V500 H980 Z" fill="#F4A261" />
          <path d="M1040 220 Q1150 140 1260 220 V470 H1040 Z" fill="#F6D5A8" />
          <rect x="990" y="430" width="70" height="90" fill="#184B3D" />
        </g>
      )}
      <ellipse cx="220" cy="860" rx="70" ry="18" fill={night ? '#F2B86B' : '#184B3D'} opacity="0.8" />
    </svg>
  )
}

export function PhoneArt({ theme, zone }: { theme: ThemeName; zone: string }) {
  if (theme === 'tokyo') return null
  const night = theme === 'midnight'
  const title = zone === 'window' ? (night ? '雨夜窗边' : '拱窗') : zone === 'shelf' ? '另一套书柜' : night ? '低位暖灯' : '胡桃木书桌'
  return (
    <div className={`phone-art ${night ? 'night' : 'dusk'}`} aria-hidden="true">
      <strong>{title}</strong>
    </div>
  )
}
