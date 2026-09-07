import { shadeColor } from '../utils/color'
import './IsoCube.css'

interface IsoCubeProps {
  color: string
  icon: string
  width?: number
  height?: number
  hasTopBox?: boolean // 상부장(윗칸) 표시 여부 - 싱크대용
}

// 순수 CSS skew 기법으로 그린 등각(isometric) 큐브. 가구/수납장을 입체감 있게 표현한다.
export function IsoCube({ color, icon, width = 46, height = 50, hasTopBox = false }: IsoCubeProps) {
  const front = color
  const top = shadeColor(color, 22)
  const side = shadeColor(color, -18)

  return (
    <div className="iso-cube-wrap" style={{ width, height: height + (hasTopBox ? 22 : 0) }}>
      {hasTopBox && (
        <div
          className="iso-cube iso-cube-upper"
          style={
            {
              width,
              height: 16,
              '--front': shadeColor(color, 10),
              '--top': shadeColor(color, 30),
              '--side': shadeColor(color, -10),
            } as React.CSSProperties
          }
        />
      )}
      <div
        className="iso-cube"
        style={
          {
            width,
            height,
            '--front': front,
            '--top': top,
            '--side': side,
          } as React.CSSProperties
        }
      >
        <span className="iso-cube-icon">{icon}</span>
      </div>
    </div>
  )
}
