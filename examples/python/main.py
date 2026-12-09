def greet_user(name, age):
    if age >= 18:
        return f"Hello, {name.strip().title()}!"
    else:
        return f"Hi, {name.upper()}!"

users=[("ada",36),("linus",17),("grace",85)]
for name,age in users:
    print(greet_user(name,age))
