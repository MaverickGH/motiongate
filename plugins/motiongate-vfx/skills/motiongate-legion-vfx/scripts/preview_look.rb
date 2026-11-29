# frozen_string_literal: true

module MotionGate
  module PreviewLook
    COLOR = {'exposure' => [-45,45], 'contrast' => [0.65,1.55], 'saturation' => [0.4,1.8],
             'warmth' => [-30,30], 'tint' => [-25,25]}.freeze
    CAPS = {'size' => [56,150], 'bottom' => [240,1920], 'plate_alpha' => [0,255]}.freeze
    STATS = %w[low mid high warm tint sat].freeze
    STYLES = %w[editorial outline punch glass].freeze
    FONTS = %w[ubuntu-bold geist-bold inter-bold inter-black].freeze

    module_function

    def look(data)
      raise InvalidEdit, 'Нужны настройки цвета или CAPS' unless data.is_a?(Hash)

      out = {}
      if data.key?('color_grade')
        grade = data.fetch('color_grade')
        raise InvalidEdit, 'Неверные настройки цвета' unless grade.is_a?(Hash)
        out['color_grade'] = COLOR.to_h { |key, bounds| [key, number(grade.fetch(key), *bounds)] }
      end
      if data.key?('caption_look')
        caps = data.fetch('caption_look')
        raise InvalidEdit, 'Неверный стиль CAPS' unless caps.is_a?(Hash)
        values = CAPS.to_h { |key, bounds| [key, number(caps.fetch(key), *bounds).round] }
        %w[text accent plate_color].each do |key|
          value = caps.fetch(key)
          raise InvalidEdit, 'Цвет задаётся в формате #RRGGBB' unless value.is_a?(String) && /\A#[a-fA-F0-9]{6}\z/.match?(value)
          values[key] = value.downcase
        end
        style, font = caps.values_at('style','font_role')
        raise InvalidEdit, 'Выберите доступные стиль и шрифт CAPS' unless STYLES.include?(style) && FONTS.include?(font)
        out['caption_look'] = values.merge('style'=>style,'font_role'=>font)
      end
      raise InvalidEdit, 'Нужны настройки цвета или CAPS' if out.empty?

      out
    end

    def match(reference, source)
      r,s = [reference,source].map do |stats|
        raise InvalidEdit, 'Недостаточно цвета для сравнения' unless stats.is_a?(Hash)
        STATS.to_h { |key| [key, number(stats.fetch(key), -255,255)] }
      end
      contrast = ((r['high']-r['low']).fdiv([s['high']-s['low'],12].max)).clamp(*COLOR['contrast'])
      {
        'exposure' => r['mid']-128-(s['mid']-128)*contrast,
        'contrast' => contrast,
        'saturation' => r['sat'].fdiv([s['sat'],10].max),
        'warmth' => r['warm']-s['warm'],
        'tint' => r['tint']-s['tint']
      }.each_with_object({}) { |(key,value),out| out[key]=value.clamp(*COLOR[key]).round(3) }
    end

    def number(value, low, high)
      unless value.is_a?(Numeric) && value.finite? && value.between?(low,high)
        raise InvalidEdit, 'Параметр оформления вне допустимого диапазона'
      end
      value
    end
  end
end
