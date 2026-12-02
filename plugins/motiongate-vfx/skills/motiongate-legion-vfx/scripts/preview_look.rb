# frozen_string_literal: true

require 'json'
require 'securerandom'

module MotionGate
  module PreviewLook
    COLOR = {'exposure' => [-45,45], 'contrast' => [0.65,1.55], 'saturation' => [0.4,1.8],
             'warmth' => [-30,30], 'tint' => [-25,25]}.freeze
    CAPS = {'size' => [56,150], 'bottom' => [240,1920], 'plate_alpha' => [0,255]}.freeze
    KEYS = %w[color_grade caption_look].freeze
    PRESET_LIMIT = 50
    STATS = %w[low mid high warm tint sat].freeze
    STYLES = %w[editorial outline punch glass].freeze
    ASSETS = File.expand_path('../assets', __dir__)
    TYPEFACES = JSON.parse(File.read(File.join(ASSETS, 'typefaces.json'))).reject { |_, face| face['latin_only'] }.freeze
    FONT_CHOICES = TYPEFACES.transform_values { |face| face.slice('label', 'weight') }.freeze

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
        raise InvalidEdit, 'Выберите доступные стиль и шрифт CAPS' unless STYLES.include?(style) && TYPEFACES.key?(font)
        out['caption_look'] = values.merge('style'=>style,'font_role'=>font)
      end
      raise InvalidEdit, 'Нужны настройки цвета или CAPS' if out.empty?

      out
    end

    def edit_clip(state, data)
      all = state['clip_looks'] ||= {}
      current = all.fetch(data.fetch('clip'), {})
      if data.key?('inherit')
        key = data.fetch('inherit')
        raise InvalidEdit, 'Выберите цвет или стиль CAPS' unless KEYS.include?(key)

        current = current.reject { |field, _| field == key }
      else
        current = current.merge(look(data.fetch('look')))
      end
      current.empty? ? all.delete(data.fetch('clip')) : all[data.fetch('clip')] = current
    end

    def edit_presets(state, data)
      presets = state['look_presets'] ||= []
      if data.fetch('kind') == 'look-preset-delete'
        raise InvalidEdit, 'Пресет не найден' unless presets.reject! { |preset| preset['id'] == data.fetch('id') }

        return
      end
      name = data.fetch('name')
      unless name.is_a?(String) && !name.strip.empty? && name.length <= 64 && !name.match?(/[[:cntrl:]]/)
        raise InvalidEdit, 'Введите название пресета до 64 символов'
      end
      name = name.strip
      raise InvalidEdit, 'Такое название пресета уже есть' if presets.any? { |preset| preset['name'].casecmp?(name) }
      raise InvalidEdit, 'В проекте можно сохранить до 50 пресетов' if presets.size >= PRESET_LIMIT

      presets << {'id' => SecureRandom.hex(8), 'name' => name, 'look' => look(data.fetch('look'))}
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
