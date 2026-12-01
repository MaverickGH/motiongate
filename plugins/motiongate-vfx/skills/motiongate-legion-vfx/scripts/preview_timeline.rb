# frozen_string_literal: true

module MotionGate
  class TimelineEdit
    KINDS = %w[effect-add effect-delete effect-duplicate effect-timing focus-update keyframe-save keyframe-delete keyframe-move keyframe-copy].freeze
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
      'focus' => {'type' => 'browser', 'title' => 'Приближение', 'full_stage' => true,
                  'box' => [64, 250, 986, 1330], 'source_label' => 'Загруженное изображение'},
      'metric' => {'type' => 'metrics', 'variant' => 'editorial-stat', 'title' => 'Пример показателя',
                   'items' => [{'value' => 100, 'unit' => '', 'approximate' => false}],
                   'box' => [92, 294, 906, 676], 'source_label' => 'Демонстрационные данные', 'theme' => 'graphite'},
      'address' => {'type' => 'cta', 'variant' => 'address-hold', 'url' => 'example.com'}
    }.freeze
    EASINGS = %w[linear ease-in ease-out ease-in-out].freeze
    KEY_EPSILON = 1e-6
    SCREEN_ASSET = %r{\Aeditor-assets/[0-9a-f]{32}\.webp\z}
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
        if @request['preset'] == 'focus'
          asset = phone_screens.first
          raise InvalidEdit, 'Добавьте одно изображение' unless @request.fetch('screens').length == 1
          raise InvalidEdit, 'Для приближения нужны хотя бы 1,2 с' if ending-start < 1.2

          shot = {'image' => asset['image'], 'fit' => 'cover'}
          effect['shots'] = [shot.merge('at' => start, 'label' => 'Общий план'),
                             shot.merge('at' => (start+0.5).round(6), 'label' => 'Деталь', 'transition' => 'focus',
                                        'transition_seconds' => 0.45, 'focus_ease' => 'ease-in-out')]
        end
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
        if effect['type'] == 'transition' && @request.key?('transition_variant')
          variant = @request.fetch('transition_variant')
          raise InvalidEdit, 'Выберите поддерживаемый переход' unless %w[wipe dip-dark dip-light].include?(variant)

          @effects[index]['variant'] = variant
        end
        # Shortening an effect also removes keys outside its new interval.
        @effects[index]['transform_keys']&.reject! { |key| key['at'] >= ending }
        [[start, effect.fetch('start')].min, [ending, effect.fetch('end')].max]
      when 'focus-update'
        effect = selected
        update_focus(effect)
        effect.values_at('start','end')
      when 'keyframe-save', 'keyframe-delete', 'keyframe-move', 'keyframe-copy'
        effect = selected
        edit_keys(effect)
        effect.values_at('start', 'end')
      end
    end

    private

    def update_focus(effect)
      shots, slot = effect['shots'], @request.fetch('shot')
      unless effect['type'] == 'browser' && !effect['variant'] && shots.is_a?(Array) &&
             slot.is_a?(Integer) && slot.between?(1,shots.length-1) && shots[slot]['transition'] == 'focus'
        raise InvalidEdit, 'Выберите переход приближения'
      end

      previous, shot = shots.values_at(slot-1,slot)
      at = @request.fetch('at')
      seconds = @request.fetch('seconds')
      ease = @request.fetch('ease')
      boundary = shots[slot+1]&.fetch('at') || effect.fetch('end')
      unless [at,seconds].all? { |value| value.is_a?(Numeric) && value.finite? } &&
             seconds.between?(0.1,3) && at>previous.fetch('at') && at+seconds < boundary && EASINGS.include?(ease)
        raise InvalidEdit, 'Оставьте время для общего плана, движения и остановки до следующего кадра'
      end

      crops = %w[wide detail].map do |field|
        region = @request[field]
        next if region.nil?
        unless region.is_a?(Array) && region.length == 4 &&
               region.all? { |value| value.is_a?(Integer) && value.between?(0,16_384) } &&
               region[2]-region[0]>=16 && region[3]-region[1]>=16
          raise InvalidEdit, 'Выделите прямоугольную область шириной и высотой от 16 пикселей'
        end
        region
      end
      [previous,shot].zip(crops).each { |view,crop| crop ? view['crop'] = crop : view.delete('crop') }
      shot.merge!('at'=>at, 'transition_seconds'=>seconds, 'focus_ease'=>ease)
    end

    def phone_screens
      rows = @request.fetch('screens')
      unless rows.is_a?(Array) && rows.length.between?(1, 3)
        raise InvalidEdit, 'Добавьте от одного до трёх скриншотов'
      end
      rows.map do |row|
        raise InvalidEdit, 'Неверный экран телефона' unless row.is_a?(Hash)

        file, name = row.values_at('image', 'label')
        unless file.is_a?(String) && SCREEN_ASSET.match?(file) &&
               name.is_a?(String) && name.strip.length.between?(1, 44)
          raise InvalidEdit, 'У каждого телефона должен быть скриншот и подпись до 44 символов'
        end
        {'image' => file, 'label' => name.strip}
      end
    end

    def edit_keys(effect)
      unless %w[panel diagram cta].include?(effect['type']) || %w[phone-showcase source-zoom editorial-stat].include?(effect['variant'])
        raise InvalidEdit, 'У эффекта нет редактируемых ключей'
      end

      at = key_time(effect, @request.fetch('at'), quantize: false)
      keys = effect.fetch('transform_keys', []).dup
      source = keys.min_by { |entry| (entry.fetch('at')-at).abs }
      source = nil if source && (source.fetch('at')-at).abs >= KEY_EPSILON
      case @request.fetch('kind')
      when 'keyframe-save'
        at = source ? source.fetch('at') : key_time(effect, at)
        effect['transform_anchor'] ||= anchor(effect)
        if keys.empty? && at > effect['start']+KEY_EPSILON
          keys << key(effect, effect['start'], *effect['transform_anchor'], 1, 0, 1)
        end
        saved = key(effect, at, *@request.values_at('x','y','scale','angle','opacity'))
        keys.delete(source)
        keys << saved.merge(key_easing(source))
      when 'keyframe-delete'
        raise InvalidEdit, 'На этом кадре ключа нет' unless source

        keys.delete(source)
      when 'keyframe-move', 'keyframe-copy'
        raise InvalidEdit, 'Исходный ключ не найден' unless source

        target = key_time(effect, @request.fetch('to'))
        if keys.any? { |entry| (entry.fetch('at')-target).abs < KEY_EPSILON }
          raise InvalidEdit, 'В этой позиции уже есть ключ'
        end

        keys.delete(source) if @request.fetch('kind') == 'keyframe-move'
        keys << source.merge('at' => target)
      end
      raise InvalidEdit, 'Допустимо до 180 ключей на эффект' if keys.length > 180

      effect['transform_keys'] = keys.sort_by { |entry| entry.fetch('at') }
    end

    def key_time(effect, value, quantize: true)
      unless value.is_a?(Numeric) && value.finite? && value >= effect['start']-KEY_EPSILON && value < effect['end']
        raise InvalidEdit, 'Поставьте курсор внутри эффекта'
      end

      at = [quantize ? value.round(6) : value, effect['start']].max
      raise InvalidEdit, 'Поставьте курсор внутри эффекта' if at >= effect['end']

      at
    end

    def key_easing(existing)
      previous = existing || {}
      ease = @request.fetch('ease', previous.fetch('ease', 'linear'))
      strength = @request.fetch('ease_strength', previous.fetch('ease_strength', 1))
      unless EASINGS.include?(ease) && strength.is_a?(Numeric) && strength.finite? && strength.between?(0, 1)
        raise InvalidEdit, 'Выберите кривую и силу плавности от 0 до 100%'
      end
      ease == 'linear' ? {} : {'ease' => ease, 'ease_strength' => strength}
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
      shifted = shift_clocks(clone(effect), start - original_start).merge('start' => start, 'end' => ending)
      if effect['type']=='browser' && !effect['variant'] && effect['shots']&.first
        shifted['shots'].first['at'] = start
      end
      shifted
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
