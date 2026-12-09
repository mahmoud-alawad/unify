use std::collections::HashMap;
use std::fmt;

struct User {
    name: String,
    age: u32,
}

impl fmt::Display for User {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        write!(f, "{} ({})", self.name, self.age)
    }
}

fn greet(user: &User) -> String {
    if user.age >= 18 {
        format!("Hello, {}", user.name)
    } else {
        format!("Hi, {}", user.name.to_uppercase())
    }
}

fn main() {
    let users = vec![
        User {
            name: "ada".to_string(),
            age: 36,
        },
        User {
            name: "linus".to_string(),
            age: 17,
        },
    ];
    let mut by_name: HashMap<String, u32> = HashMap::new();
    for u in &users {
        by_name.insert(u.name.clone(), u.age);
        println!("{}", greet(u));
    }
    println!("{}", users[0]);
}
