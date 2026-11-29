# frozen_string_literal: true

module MotionGate
  class TimelineEdit
    KINDS = %w[effect-add effect-delete effect-duplicate effect-timing keyframe-save keyframe-delete].freeze
    PRESETS = {
      'phones' => {'type' => 'browser', 'variant' => 'phone-showcase', 'title' => 'Обзор экранов', 'full_stage' => false},
      'panel' => {'type' => 'panel', 'variant' => 'editorial', 'title' => 'Заголовок', 'lines' => []},
      'diagram' => {'type' => 'diagram', 'variant' => 'signal-flow', 'title' => 'Схема',
                    'nodes' => [{'label' => 'Источник', 'box' => [130, 450, 950, 565], 'icon' => 'prompt'},
                                {'label' => 'Результат', 'box' => [130, 730, 950, 845], 'icon' => 'layers'}],
                    'edges' => [{'from' => 0, 'to' => 1, 'seconds' => 0.35}]},
      'icons' => {'type' => 'panel', 'variant' => 'icon-strip', 'title' => 'Иконки',
                  'items' => [{'icon' => 'folder', 'label' => 'Ресурсы'},
                              {'icon' => 'code', 'label' => 'Код'}]},
      'address' => {'type' => 'cta', 'variant' => 'address-hold', 'url' => 'example.com'}
    }.freeze
    CLOCK_KEYS = %w[at time start end].freeze
    CLOCK_LISTS = %w[row_times step_times word_times line_times].freeze

    def initialize(effects, request, duration)
      @effects = effects
      @request = request
      @duration = duration
    end

    def apply
      case @request.fetch('kind')
      when 'effect-add'
        preset = PRESETS[@request.fetch('preset')]
        raise InvalidEdit, 'Шаблон эффекта не найден' unless preset

        start, ending = bounds
        effect = clone(preset).merge('start' => start, 'end' => ending)
        effect['screens'] = phone_screens if effect['variant'] == 'phone-showcase'
        if (position = @request['position'])
          unless position.is_a?(Array) && position.length == 2
            raise InvalidEdit, 'Выберите позицию в кадре'
          end
          effect['transform_anchor'] = anchor(effect)
          effect['transform_keys'] = [key(effect, start, position[0], position[1], 1, 0, 1)]
        end
        @effects << effect
        [start, ending]
      when 'effect-delete'
        effect = selected
        @effects.delete_at(@request.fetch('index'))
        effect.values_at('start', 'end')
      when 'effect-duplicate'
        effect = selected
        start, ending = bounds
        duration = effect.fetch('end') - effect.fetch('start')
        raise InvalidEdit, 'У копии должна сохраниться длительность' if ((ending - start) - duration).abs > 0.001

        @effects << shifted(effect, start, ending)
        [start, ending]
      when 'effect-timing'
        index = @request.fetch('index')
        effect = selected
        start, ending = bounds
        order = @request.fetch('z_index', effect.fetch('z_index', 0))
        plane = @request.fetch('plane', effect.fetch('plane', 'front'))
        unless order.is_a?(Integer) && order.between?(-999, 999) && %w[front behind].include?(plane)
          raise InvalidEdit, 'Проверьте порядок и плоскость эффекта'
        end

        @effects[index] = shifted(effect, start, ending).merge('plane' => plane, 'z_index' => order)
        # Shortening an effect also removes keys outside its new interval.
        @effects[index]['transform_keys']&.reject! { |key| key['at'] >= ending }
        [[start, effect.fetch('start')].min, [ending, effect.fetch('end')].max]
      when 'keyframe-save', 'keyframe-delete'
        effect = selected
        edit_keys(effect)
        effect.values_at('start', 'end')
      end
    end

    private

    def phone_screens
      rows = @request.fetch('screens')
      unless rows.is_a?(Array) && rows.length.between?(1, 3)
        raise InvalidEdit, 'Добавьте от одного до трёх скриншотов'
      end
      rows.map do |row|
        raise InvalidEdit, 'Неверный экран телефона' unless row.is_a?(Hash)

        file, name = row.values_at('image', 'label')
        unless file.is_a?(String) && %r{\Aeditor-assets/[0-9a-f]{32}\.webp\z}.match?(file) &&
               name.is_a?(String) && name.strip.length.between?(1, 44)
          raise InvalidEdit, 'У каждого телефона должен быть скриншот и подпись до 44 символов'
        end
        {'image' => file, 'label' => name.strip}
      end
    end

    def edit_keys(effect)
      unless %w[panel diagram cta].include?(effect['type']) || effect['variant'] == 'phone-showcase'
        raise InvalidEdit, 'Ключи доступны для телефонов, схем, плашек и адресов'
      end

      at = @request.fetch('at')
      unless at.is_a?(Numeric) && at.finite? && at >= effect['start']-1e-6 && at < effect['end']
        raise InvalidEdit, 'Поставьте курсор внутри эффекта'
      end

      at = [at, effect['start']].max.round(6)
      keys = effect.fetch('transform_keys', [])
      before = keys.any? { |entry| (entry['at']-at).abs < 1e-6 }
      keys = keys.reject { |entry| (entry['at']-at).abs < 1e-6 }
      if @request['kind'] == 'keyframe-save'
        effect['transform_anchor'] ||= anchor(effect)
        if keys.empty? && !before && at > effect['start']+1e-6
          keys << key(effect, effect['start'], *effect['transform_anchor'], 1, 0, 1)
        end
        keys << key(effect, at, *@request.values_at('x','y','scale','angle','opacity'))
      elsif !before
        raise InvalidEdit, 'На этом кадре ключа нет'
      end
      effect['transform_keys'] = keys.sort_by { |entry| entry['at'] }
    end

    def anchor(effect)
      if (box = effect['box'])
        return [(box[0]+box[2])/2.0, (box[1]+box[3])/2.0]
      end
      case effect['variant']
      when 'phone-showcase' then [540, 824]
      when 'editorial' then [540, 1209]
      when 'icon-strip' then [540, 1220]
      when 'address-hold' then [540, 1162]
      when 'signal-flow'
        boxes = effect.fetch('nodes').map { |node| node.fetch('box') }
        [(boxes.map(&:first).min+boxes.map { |b| b[2] }.max)/2.0,
         (boxes.map { |b| b[1] }.min+boxes.map(&:last).max)/2.0]
      else effect['type'] == 'panel' ? [540, 1230] : [540, 960]
      end
    end

    def key(_effect, at, x, y, scale, angle, opacity)
      values = [x, y, scale, angle, opacity]
      limits = [[-1080,2160],[-1920,3840],[0.05,5],[-3600,3600],[0,1]]
      unless values.zip(limits).all? { |value, (lo, hi)| value.is_a?(Numeric) && value.finite? && value.between?(lo,hi) }
        raise InvalidEdit, 'Проверьте положение, масштаб, поворот и прозрачность'
      end

      {'at' => at, 'x' => x, 'y' => y, 'scale' => scale, 'angle' => angle, 'opacity' => opacity}
    end

    def selected
      index = @request.fetch('index')
      unless index.is_a?(Integer) && index.between?(0, @effects.length - 1)
        raise InvalidEdit, 'Эффект не найден'
      end

      @effects.fetch(index)
    end

    def clone(value)
      JSON.parse(JSON.generate(value))
    end

    def bounds
      start, ending = @request.values_at('start', 'end')
      unless [start, ending].all? { |value| value.is_a?(Numeric) && value.finite? } &&
             start >= 0 && ending <= @duration + 0.0001 && ending - start >= 0.1 - 0.0001
        raise InvalidEdit, 'Эффект должен занимать минимум 0,1 с и оставаться в пределах ролика'
      end

      [start, ending]
    end

    def shifted(effect, start, ending)
      original_start = effect.fetch('start')
      shift_clocks(clone(effect), start - original_start).merge('start' => start, 'end' => ending)
    end

    def shift_clocks(value, delta)
      case value
      when Array
        value.map { |item| shift_clocks(item, delta) }
      when Hash
        value.each_with_object({}) do |(key, item), output|
          output[key] = if CLOCK_KEYS.include?(key) && item.is_a?(Numeric)
                          (item + delta).round(6)
                        elsif CLOCK_LISTS.include?(key) && item.is_a?(Array)
                          item.map { |time| (time + delta).round(6) }
                        else
                          shift_clocks(item, delta)
                        end
        end
      else
        value
      end
    end
  end
end
